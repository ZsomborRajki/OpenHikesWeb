//
// One square of heights as the tile server packs it, read as the iOS app
// reads it (ElevationSquareFile.swift).
//
// The envelope is `OHEL`, version 1 (`packed-bytes.ts`), and the body is:
//
//     rows, columns          unsigned LEB128, each at most 3,600
//     low bytes              one a post, row by row from the north-west
//     high bytes             one a post, in the same order
//
// Each post is Copernicus' height in whole meters, written as how far it is
// from the plane through its neighbors to the west, the north and the
// north-west (`west + north − north-west`; the one neighbor it has along the
// first row or column, and nothing at the first post), zigzagged so a small
// difference of either sign is a small number. The arithmetic wraps at 16
// bits both ways, so every square reads back exactly as it was written.
// −32768 is a post with no height: ground Copernicus does not give away.
//

import {
	PackedFileError,
	PackedReader,
	unpackedBody,
	type Inflate,
	type PackedProblem
} from '#lib/tiles/packed-bytes.ts';

/** A post with no height. */
export const UNKNOWN_HEIGHT = -32_768;

export interface ElevationSquareFile {
	readonly rows: number;
	readonly columns: number;
	/** Every post's height in whole meters, row by row from the north-west, or `UNKNOWN_HEIGHT`. */
	readonly heights: Int16Array;
}

/** Why some bytes are not a square of heights: the packed format's reasons, the wrong letters `notASquare`. */
type ElevationSquareProblem = Exclude<PackedProblem, 'wrongFormat'> | 'notASquare';

export type ElevationSquareRead =
	| { readonly ok: true; readonly square: ElevationSquareFile }
	| { readonly ok: false; readonly problem: ElevationSquareProblem };

const MAGIC = 'OHEL';
/** The only version this build reads (ElevationSquareFile.swift:49). */
const FORMAT_VERSION = 1;
/** The most posts a side holds: a degree tile's rows (ElevationSquareFile.swift:157). */
const MAXIMUM_SIDE = 3600;
const BYTE = 256;

/** The square `file` holds, checked from its envelope to its last post. */
export async function readElevationSquare(
	file: Uint8Array,
	inflate: Inflate,
	maximumBytes?: number
): Promise<ElevationSquareRead> {
	try {
		const body = await unpackedBody(file, MAGIC, FORMAT_VERSION, inflate, maximumBytes);
		return { ok: true, square: squareOf(new PackedReader(body)) };
	} catch (error) {
		if (!(error instanceof PackedFileError)) throw error;
		return { ok: false, problem: error.problem === 'wrongFormat' ? 'notASquare' : error.problem };
	}
}

/** The height of the post at `index`, or `null` for one with none. */
export function heightAt(square: ElevationSquareFile, index: number): number | null {
	const height = square.heights[index];
	return height === undefined || height === UNKNOWN_HEIGHT ? null : height;
}

function squareOf(reader: PackedReader): ElevationSquareFile {
	const rows = reader.readCount(MAXIMUM_SIDE);
	const columns = reader.readCount(MAXIMUM_SIDE);
	const count = rows * columns;
	const planes = reader.remainder;
	if (rows === 0 || columns === 0 || planes.length !== count * 2) {
		throw new PackedFileError('corrupt');
	}
	const heights = new Int16Array(count);
	const high = planes.subarray(count);
	for (const [index, low] of planes.subarray(0, count).entries()) {
		const zigzag = low + (high[index] ?? 0) * BYTE;
		const residual = zigzag % 2 === 0 ? zigzag / 2 : -(zigzag + 1) / 2;
		// An Int16Array wraps what it is given, as the app's `&+` does.
		heights[index] = residual + predicted(heights, index, columns);
	}
	return { rows, columns, heights };
}

/** What the posts already read say the post at `index` is (ElevationSquareFile.swift:110-118). */
export function predicted(heights: Int16Array, index: number, columns: number): number {
	const firstRow = index < columns;
	const firstColumn = index % columns === 0;
	const post = (at: number) => heights[at] ?? 0;
	if (firstRow) return firstColumn ? 0 : post(index - 1);
	if (firstColumn) return post(index - columns);
	return post(index - 1) + post(index - columns) - post(index - columns - 1);
}
