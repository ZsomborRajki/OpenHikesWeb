//
// The byte format the tile server's squares share, as the iOS app reads it
// (PackedBytes.swift): an envelope that says which file it is and how its
// body is packed, and a body of unsigned LEB128 integers, zigzag steps and
// numbered strings.
//
// Everything a reader takes is checked on the way in, a count against the
// bytes that are left and an index against the strings, because what arrives
// here came over a network and is drawn on a map. OpenStreetMap's ids are
// past 2^31, out of reach of JavaScript's 32-bit bit operators, so an integer
// is read with arithmetic, and one past 2^53 − 1, which a number cannot hold
// exactly, is refused. No square holds one.
//
// Unpacking DEFLATE is the browser's (`DecompressionStream`), so it is handed
// in, as `fetch` is.
//

/**
 * Raw DEFLATE (RFC 1951) unpacked: `payload` to the `length` bytes the
 * envelope says it holds. Rejects a stream that does not end there.
 */
export type Inflate = (payload: Uint8Array, length: number) => Promise<Uint8Array>;

/**
 * Why some bytes are not a file of the format asked for:
 * - `wrongFormat`: its first four bytes are another format's.
 * - `unsupportedVersion`, `unsupportedMethod`: a format or a packing this
 *   build does not read.
 * - `truncated`: the bytes stop before the file does.
 * - `corrupt`: the body says something no writer of the format would.
 */
export type PackedProblem =
	'wrongFormat' | 'unsupportedVersion' | 'unsupportedMethod' | 'truncated' | 'corrupt';

/** What a reader throws, caught by the one that answers for the whole file. */
export class PackedFileError extends Error {
	readonly problem: PackedProblem;

	constructor(problem: PackedProblem) {
		super(`Not a file of this format: ${problem}`);
		this.problem = problem;
	}
}

/**
 * The largest body a reader unpacks (PackedBytes.swift:52): far past any
 * square, and small enough that a file lying about its length cannot ask for
 * the browser's memory.
 */
const MAXIMUM_BODY_BYTES = 64 * 1024 * 1024;
/** How the body is packed: as it is, or as raw DEFLATE. */
const STORED = 0;
const DEFLATE = 1;
/** A 64-bit number is ten groups of seven bits at most. */
const MAXIMUM_VARINT_BYTES = 10;
const GROUP = 128;

const UTF8 = new TextDecoder('utf-8', { fatal: true });

/**
 * The unpacked body of `file`, whose envelope must be `magic`, four ASCII
 * letters, then `version`. A packed body is taken only when it unpacks to
 * exactly the length the envelope gives (PackedBytes.swift:67-89).
 */
export async function unpackedBody(
	file: Uint8Array,
	magic: string,
	version: number,
	inflate: Inflate,
	maximumBytes = MAXIMUM_BODY_BYTES
): Promise<Uint8Array> {
	const envelope = new PackedReader(file);
	const letters = envelope.readBytes(magic.length);
	if (!letters.every((byte, index) => byte === magic.charCodeAt(index))) {
		throw new PackedFileError('wrongFormat');
	}
	if (envelope.readByte() !== version) throw new PackedFileError('unsupportedVersion');
	const method = envelope.readByte();
	if (method !== STORED && method !== DEFLATE) throw new PackedFileError('unsupportedMethod');
	const length = envelope.readCount(Math.min(maximumBytes, MAXIMUM_BODY_BYTES));
	const packed = envelope.remainder;
	// The inflater may copy its input even when the declared output is tiny.
	if (packed.length > maximumBytes) throw new PackedFileError('corrupt');
	if (method === STORED) {
		if (packed.length !== length) throw new PackedFileError('truncated');
		return packed;
	}
	return inflatedBody(packed, length, inflate);
}

async function inflatedBody(
	packed: Uint8Array,
	length: number,
	inflate: Inflate
): Promise<Uint8Array> {
	// The writer packs only a body that packing makes smaller, so never an empty one.
	if (length === 0 || packed.length === 0) throw new PackedFileError('corrupt');
	let body: Uint8Array;
	try {
		body = await inflate(packed, length);
	} catch {
		throw new PackedFileError('corrupt');
	}
	if (body.length !== length) throw new PackedFileError('corrupt');
	return body;
}

/** Reads a body front to back, refusing what no writer would have written. */
export class PackedReader {
	readonly #bytes: Uint8Array;
	#offset = 0;

	constructor(bytes: Uint8Array) {
		this.#bytes = bytes;
	}

	get isAtEnd(): boolean {
		return this.#offset === this.#bytes.length;
	}

	/** Everything not yet read. */
	get remainder(): Uint8Array {
		return this.#bytes.subarray(this.#offset);
	}

	readByte(): number {
		const byte = this.#bytes[this.#offset];
		if (byte === undefined) throw new PackedFileError('truncated');
		this.#offset += 1;
		return byte;
	}

	readBytes(count: number): Uint8Array {
		if (count > this.#bytes.length - this.#offset) throw new PackedFileError('truncated');
		this.#offset += count;
		return this.#bytes.subarray(this.#offset - count, this.#offset);
	}

	/** An unsigned LEB128 integer: seven bits a byte, least significant first. */
	readVarint(): number {
		let value = 0;
		let place = 1;
		for (let group = 0; group < MAXIMUM_VARINT_BYTES; group += 1) {
			const byte = this.readByte();
			value += (byte % GROUP) * place;
			if (value > Number.MAX_SAFE_INTEGER) throw new PackedFileError('corrupt');
			if (byte < GROUP) return value;
			place *= GROUP;
		}
		throw new PackedFileError('corrupt');
	}

	/** A signed step, zigzag-encoded: 0, 1, 2, 3 … are 0, −1, 1, −2 … */
	readStep(): number {
		const value = this.readVarint();
		return value % 2 === 0 ? value / 2 : -(value + 1) / 2;
	}

	/**
	 * A count of things that follow, each at least a byte long, so a count
	 * past the bytes that are left is a lie, told before anything is made for
	 * it. `limit` replaces that bound for a count of something else.
	 */
	readCount(limit?: number): number {
		const count = this.readVarint();
		if (count > (limit ?? this.#bytes.length - this.#offset)) throw new PackedFileError('corrupt');
		return count;
	}

	readString(): string {
		const text = this.readBytes(this.readCount());
		try {
			return UTF8.decode(text);
		} catch {
			throw new PackedFileError('corrupt');
		}
	}

	/** A count, then each string as its length and its UTF-8. */
	readStrings(maximum = Number.MAX_SAFE_INTEGER): string[] {
		const count = this.readCount();
		if (count > maximum) throw new PackedFileError('corrupt');
		const strings: string[] = [];
		for (let index = 0; index < count; index += 1) strings.push(this.readString());
		return strings;
	}

	/** One of `strings`, by its index. */
	readIndexedString(strings: readonly string[]): string {
		const string = strings[this.readVarint()];
		if (string === undefined) throw new PackedFileError('corrupt');
		return string;
	}
}

const INT32_MAX = 2 ** 31 - 1;
const INT32_MIN = -(2 ** 31);
const POLE_DEGREES = 90;
const ANTIMERIDIAN_DEGREES = 180;

interface Position {
	latitude: number;
	longitude: number;
}
/** PackedBytes.swift checks the scale and every position across way boundaries. */
export function readScale(reader: PackedReader): number {
	const scale = reader.readCount(INT32_MAX);
	if (scale === 0) throw new PackedFileError('corrupt');
	return scale;
}
export function readPosition(reader: PackedReader, cursor: Position, scale: number): void {
	cursor.latitude = stepped(cursor.latitude, reader.readStep());
	cursor.longitude = stepped(cursor.longitude, reader.readStep());
	if (!isOnTheGlobe(cursor, scale)) throw new PackedFileError('corrupt');
}
/** `value` moved by `step`, which no square takes past what a number holds exactly. */
export function stepped(value: number, step: number): number {
	const moved = value + step;
	if (!Number.isSafeInteger(moved)) throw new PackedFileError('corrupt');
	return moved;
}

/**
 * Whether the cursor is a point: within the poles and the antimeridian, and
 * within the 32 bits the app holds a position in (PackedBytes.swift).
 */
function isOnTheGlobe({ latitude, longitude }: Position, scale: number): boolean {
	return (
		Math.abs(latitude) <= POLE_DEGREES * scale &&
		Math.abs(longitude) <= ANTIMERIDIAN_DEGREES * scale &&
		isInt32(latitude) &&
		isInt32(longitude)
	);
}

function isInt32(units: number): boolean {
	return units >= INT32_MIN && units <= INT32_MAX;
}
