import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { inflateRaw } from './adapters/deflate-raw.ts';
import { envelope, packedFile, step, strings, varint } from './packed-bytes.fixtures.ts';
import { PackedFileError, PackedReader, unpackedBody, type Inflate } from './packed-bytes.ts';

const MAGIC = 'OHGS';

/** A body that packs well: `count` small numbers, as a square's steps are. */
function bodyOf(count: number): Uint8Array {
	return Uint8Array.from({ length: count }, (_, index) => (index * 7) % 13);
}

function deflated(body: Uint8Array): Uint8Array {
	return new Uint8Array(deflateRawSync(body));
}

/** A packed file that says its body is `length` bytes long, whatever `payload` unpacks to. */
function packedDeclaring(length: number, payload: Uint8Array | readonly number[]): Uint8Array {
	return envelope({ magic: MAGIC, version: 1, method: 1, length, payload });
}

async function problemOf(file: Uint8Array, inflate: Inflate = inflateRaw): Promise<string> {
	try {
		await unpackedBody(file, MAGIC, 1, inflate);
		return 'read';
	} catch (error) {
		return error instanceof PackedFileError ? error.problem : 'thrown';
	}
}

function reader(bytes: readonly number[]): PackedReader {
	return new PackedReader(Uint8Array.from(bytes));
}

function readingProblem(read: () => unknown): string {
	try {
		read();
		return 'read';
	} catch (error) {
		return error instanceof PackedFileError ? error.problem : 'thrown';
	}
}

/** Nine groups that carry on, then the tenth. */
function tenBytes(fill: number, last: number): number[] {
	return [...Array<number>(9).fill(fill), last];
}

describe('the packed format', () => {
	it('reads a stored body as long as the envelope says', async () => {
		const body = bodyOf(20);
		const file = envelope({ magic: MAGIC, version: 1, method: 0, length: 20, payload: body });

		expect(await unpackedBody(file, MAGIC, 1, inflateRaw)).toEqual(body);
	});

	it('reads a packed body as long as the envelope says', async () => {
		const body = bodyOf(500);

		expect(await unpackedBody(packedDeclaring(500, deflated(body)), MAGIC, 1, inflateRaw)).toEqual(
			body
		);
	});

	it('packs only a body that packing makes smaller, as the app’s writer does', async () => {
		const small = packedFile(MAGIC, 1, Uint8Array.of(7));
		const large = packedFile(MAGIC, 1, bodyOf(500));

		expect(small[5]).toBe(0);
		expect(large[5]).toBe(1);
		expect(await unpackedBody(small, MAGIC, 1, inflateRaw)).toEqual(Uint8Array.of(7));
		expect(await unpackedBody(large, MAGIC, 1, inflateRaw)).toEqual(bodyOf(500));
	});

	it('reads a body unpacked in several pieces whole', async () => {
		const body = bodyOf(1_000_000);

		const read = await unpackedBody(packedFile(MAGIC, 1, body), MAGIC, 1, inflateRaw);

		// Byte by byte, saying where the two part: `toEqual` takes over a second on a megabyte.
		expect(read.length).toBe(body.length);
		expect(read.findIndex((byte, index) => byte !== body[index])).toBe(-1);
	});

	it('refuses a packed body longer than the envelope says, rather than cutting it to the length it gave', async () => {
		const square = bodyOf(500);
		const longer = deflated(Uint8Array.from([...square, ...new Uint8Array(1000)]));

		expect(await problemOf(packedDeclaring(500, longer))).toBe('corrupt');
	});

	it('refuses a packed body shorter than the envelope says', async () => {
		expect(await problemOf(packedDeclaring(501, deflated(bodyOf(500))))).toBe('corrupt');
	});

	it('refuses a packed body the envelope says is empty, though an empty stream ends where it said', async () => {
		expect(await problemOf(packedDeclaring(0, [0x03, 0x00]))).toBe('corrupt');
	});

	it('refuses a packed file with no stream at all', async () => {
		expect(await problemOf(packedDeclaring(500, []))).toBe('corrupt');
	});

	it.each([1, 2, 200])(
		'refuses a stream cut short by %d bytes, even where what it gave is the whole body',
		async (cut) => {
			const packed = deflated(bodyOf(500));

			expect(await problemOf(packedDeclaring(500, packed.subarray(0, packed.length - cut)))).toBe(
				'corrupt'
			);
		}
	);

	it('refuses a stream with bytes after its end', async () => {
		const packed = deflated(bodyOf(500));

		expect(await problemOf(packedDeclaring(500, [...packed, 1, 2, 3]))).toBe('corrupt');
	});

	it('refuses an unpacked body of another length, whoever unpacked it', async () => {
		const inflate: Inflate = (_, length) => Promise.resolve(new Uint8Array(length + 1));

		expect(await problemOf(packedDeclaring(500, deflated(bodyOf(500))), inflate)).toBe('corrupt');
	});

	it('refuses a body said to be past the largest a reader unpacks, before unpacking it', async () => {
		const inflate: Inflate = () => Promise.reject(new Error('asked to unpack'));

		expect(await problemOf(packedDeclaring(64 * 1024 * 1024 + 1, [0x03, 0x00]), inflate)).toBe(
			'corrupt'
		);
	});

	it.each([
		['another format’s letters', { magic: 'OHEL', version: 1, method: 0 }, 'wrongFormat'],
		['another version', { magic: MAGIC, version: 2, method: 0 }, 'unsupportedVersion'],
		['another packing', { magic: MAGIC, version: 1, method: 2 }, 'unsupportedMethod']
	])('refuses a file with %s', async (_, fields, problem) => {
		expect(await problemOf(envelope({ ...fields, length: 1, payload: [0] }))).toBe(problem);
	});

	it.each([
		['before its letters end', [0x4f, 0x48, 0x47]],
		['before its packing', [0x4f, 0x48, 0x47, 0x53, 0x01]],
		['inside its length', [0x4f, 0x48, 0x47, 0x53, 0x01, 0x00, 0x80]],
		['inside its stored body', [0x4f, 0x48, 0x47, 0x53, 0x01, 0x00, 0x03, 0x01, 0x02]]
	])('refuses a file cut off %s', async (_, bytes) => {
		expect(await problemOf(Uint8Array.from(bytes))).toBe('truncated');
	});

	it('refuses a stored body with more than the envelope says', async () => {
		const file = envelope({ magic: MAGIC, version: 1, method: 0, length: 1, payload: [1, 2] });

		expect(await problemOf(file)).toBe('truncated');
	});

	it.each([0, 1, 127, 128, 16_383, 16_384, 2 ** 31, 11_067_360_947, Number.MAX_SAFE_INTEGER])(
		'reads %d back as it was written',
		(value) => {
			expect(reader(varint(value)).readVarint()).toBe(value);
		}
	);

	it('reads redundant empty groups as the number they spell', () => {
		expect(reader(tenBytes(0x80, 0x00)).readVarint()).toBe(0);
	});

	it.each([
		['2^53', varint(2 ** 53)],
		['the largest 64-bit number', tenBytes(0xff, 0x01)],
		['a tenth group past the top bit', tenBytes(0x80, 0x02)]
	])('refuses %s, which a number cannot hold exactly', (_, bytes) => {
		expect(readingProblem(() => reader(bytes).readVarint())).toBe('corrupt');
	});

	it('refuses a number that goes on past ten bytes', () => {
		expect(readingProblem(() => reader([...tenBytes(0x80, 0x80), 0x00]).readVarint())).toBe(
			'corrupt'
		);
	});

	it('says a number cut off is truncated', () => {
		expect(readingProblem(() => reader([0x80, 0x80]).readVarint())).toBe('truncated');
	});

	it.each([0, -1, 1, -2, 2, 11_067_360_947, -11_067_360_947])('reads the step %d', (value) => {
		expect(reader(step(value)).readStep()).toBe(value);
	});

	it('reads a count of what is left, and refuses one past it', () => {
		expect(reader([2, 0, 0]).readCount()).toBe(2);
		expect(readingProblem(() => reader([3, 0, 0]).readCount())).toBe('corrupt');
	});

	it('reads its strings back, by their index', () => {
		const read = reader([...strings(['path', 'Kühroint']), 1]);

		expect(read.readIndexedString(read.readStrings())).toBe('Kühroint');
		expect(read.isAtEnd).toBe(true);
	});

	it('refuses an index past the strings', () => {
		const read = reader([...strings(['path']), 1]);
		const table = read.readStrings();

		expect(readingProblem(() => read.readIndexedString(table))).toBe('corrupt');
	});

	it('refuses a string that is not UTF-8', () => {
		expect(readingProblem(() => reader([1, 2, 0xc3, 0x28]).readStrings())).toBe('corrupt');
	});

	it('refuses bytes asked for past the end', () => {
		expect(readingProblem(() => reader([1, 2]).readBytes(3))).toBe('truncated');
	});
});
