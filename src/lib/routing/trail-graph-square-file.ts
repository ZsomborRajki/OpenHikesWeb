//
// One square of the routing archive, as its bytes say it, read as the iOS app
// reads it (TrailGraphSquareFile.swift): every way whose box touches the
// square's region, whole, with its `highway`, the tags a trail keeps, and
// every node with its OpenStreetMap id, so ways that share a node meet there.
//
// The envelope is `OHGS`, version 1 (`packed-bytes.ts`), and the body is
// unsigned LEB128 integers throughout:
//
//     scale                          coordinate units in one degree
//     count, then each string        every tag value, once
//     count, then each way:
//         id                         as the step from the way before
//         highway                    an index into the strings
//         tags                       a bit for each of `TRAIL_TAGS` it has
//         each tag it has            an index into the strings
//         count, then each node:
//             id                     as the step from the node before
//             latitude, longitude    as the steps from the node before
//
// A node steps from the last node written, across ways. Everything is checked
// as it is read, as the app checks it.
//

import {
	PackedFileError,
	PackedReader,
	unpackedBody,
	type Inflate,
	type PackedProblem
} from '#lib/tiles/packed-bytes.ts';

/**
 * The tags a trail keeps beside its `highway`, in the order their bits are
 * numbered (TrailGraphSquareFile.swift:65-72). `hikingRoute` is no tag of the
 * way but the name of a hiking route it is part of.
 */
export const TRAIL_TAGS = [
	'name',
	'hikingRoute',
	'sacScale',
	'trailVisibility',
	'access',
	'surface',
	'tracktype'
] as const;

type TrailTag = (typeof TRAIL_TAGS)[number];
/** The tags a way has, each by its value as OpenStreetMap writes it. */
export type TrailTags = Readonly<Partial<Record<TrailTag, string>>>;

/** One node of a way: its OpenStreetMap id, and its position in the square's units. */
interface SquareNode {
	readonly id: number;
	readonly latitude: number;
	readonly longitude: number;
}

export interface SquareWay {
	readonly id: number;
	readonly highway: string;
	readonly tags: TrailTags;
	readonly nodes: readonly SquareNode[];
}

export interface TrailGraphSquareFile {
	/** Coordinate units in one degree: a million, about 11 cm. */
	readonly coordinateScale: number;
	readonly ways: readonly SquareWay[];
}

/**
 * Why some bytes are not a square: those of the packed format, except that
 * the wrong letters are `notASquare`.
 */
type SquareProblem = Exclude<PackedProblem, 'wrongFormat'> | 'notASquare';

export type SquareRead =
	| { readonly ok: true; readonly square: TrailGraphSquareFile }
	| { readonly ok: false; readonly problem: SquareProblem };

const MAGIC = 'OHGS';
/** The only version this build reads (TrailGraphSquareFile.swift:100). */
const FORMAT_VERSION = 1;
const INT32_MAX = 2 ** 31 - 1;
const INT32_MIN = -(2 ** 31);
const POLE_DEGREES = 90;
const ANTIMERIDIAN_DEGREES = 180;

/** The square `file` holds, checked from its envelope to its last node. */
export async function readTrailGraphSquare(
	file: Uint8Array,
	inflate: Inflate
): Promise<SquareRead> {
	try {
		const body = await unpackedBody(file, MAGIC, FORMAT_VERSION, inflate);
		return { ok: true, square: squareOf(new PackedReader(body)) };
	} catch (error) {
		if (!(error instanceof PackedFileError)) throw error;
		return { ok: false, problem: error.problem === 'wrongFormat' ? 'notASquare' : error.problem };
	}
}

/** Where the last way and the last node left off, which the next step from. */
interface Cursor {
	way: number;
	node: number;
	latitude: number;
	longitude: number;
}

function squareOf(reader: PackedReader): TrailGraphSquareFile {
	const scale = reader.readVarint();
	if (scale === 0 || scale > INT32_MAX) throw new PackedFileError('corrupt');
	const strings = reader.readStrings();
	const count = reader.readCount();
	const cursor: Cursor = { way: 0, node: 0, latitude: 0, longitude: 0 };
	const ways: SquareWay[] = [];
	for (let index = 0; index < count; index += 1) {
		ways.push(wayOf(reader, strings, cursor, scale));
	}
	if (!reader.isAtEnd) throw new PackedFileError('corrupt');
	return { coordinateScale: scale, ways };
}

function wayOf(
	reader: PackedReader,
	strings: readonly string[],
	cursor: Cursor,
	scale: number
): SquareWay {
	cursor.way = stepped(cursor.way, reader.readStep());
	const highway = reader.readIndexedString(strings);
	const bits = reader.readVarint();
	// The bits can name no tag past the last.
	if (bits >= 2 ** TRAIL_TAGS.length) throw new PackedFileError('corrupt');
	const tags: Partial<Record<TrailTag, string>> = {};
	TRAIL_TAGS.forEach((tag, bit) => {
		if (((bits >> bit) & 1) === 1) tags[tag] = reader.readIndexedString(strings);
	});
	const count = reader.readCount();
	const nodes: SquareNode[] = [];
	for (let index = 0; index < count; index += 1) {
		cursor.node = stepped(cursor.node, reader.readStep());
		cursor.latitude = stepped(cursor.latitude, reader.readStep());
		cursor.longitude = stepped(cursor.longitude, reader.readStep());
		if (!isOnTheGlobe(cursor, scale)) throw new PackedFileError('corrupt');
		nodes.push({ id: cursor.node, latitude: cursor.latitude, longitude: cursor.longitude });
	}
	return { id: cursor.way, highway, tags, nodes };
}

/** `value` moved by `step`, which no square takes past what a number holds exactly. */
function stepped(value: number, step: number): number {
	const moved = value + step;
	if (!Number.isSafeInteger(moved)) throw new PackedFileError('corrupt');
	return moved;
}

/**
 * Whether the cursor is a point: within the poles and the antimeridian, and
 * within the 32 bits the app holds a position in (TrailGraphSquareFile.swift:255-264).
 */
function isOnTheGlobe({ latitude, longitude }: Cursor, scale: number): boolean {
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
