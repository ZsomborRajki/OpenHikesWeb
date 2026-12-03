//
// Heights at points, read from the tile server's elevation squares as the
// iOS app reads them (ElevationSquareLibrary.swift): the squares the points'
// posts are in, each fetched once, and each point's height read off the four
// posts around it.
//
// Every square a point needs is read, or there is no answer at all: heights
// for some points and not others would pair up wrongly. A square the server
// has no tile for, in an archive of the whole world, is sea at sea level. A
// point whose four posts are not all heights has none, `NaN`, and saying what
// that means for a line is the caller's.
//

import type { Coordinate } from '#lib/general/geodesy.ts';
import type { Inflate } from '#lib/tiles/packed-bytes.ts';
import type { SquareSource } from '#lib/tiles/square-source.ts';
import {
	columnsPerSquare,
	heightBetween,
	placeOf,
	postsAround,
	postsOf,
	ROWS_PER_SQUARE,
	squareTile,
	type ElevationSquare
} from './elevation-square-grid.ts';
import {
	heightAt,
	readElevationSquare,
	type ElevationSquareFile
} from './elevation-square-file.ts';

/** Where the squares come from, and how a packed one is unpacked. */
export interface ElevationSquares {
	readonly squares: SquareSource;
	readonly inflate: Inflate;
}

/**
 * What came of asking for heights:
 * - `read`: one height a point, in the order asked, `NaN` where the ground
 *   has none.
 * - `tooLong`: the points need more than 64 squares, and none was asked for.
 * - `unavailable`: a square could not be read, or the reader gave up.
 */
export type HeightsAnswer =
	| { readonly status: 'read'; readonly heights: readonly number[] }
	| { readonly status: 'tooLong' }
	| { readonly status: 'unavailable' };

/** Reads heights at points: `readHeights`, with the tile server's squares. */
export type HeightReader = (
	coordinates: readonly Coordinate[],
	signal?: AbortSignal
) => Promise<HeightsAnswer>;

/**
 * The most squares one answer reads (ElevationSquareLibrary.swift:71): about
 * 150 km of line in the Alps, and a few megabytes.
 */
const MAXIMUM_SQUARES = 64;

/** A square as read: its file, or `null` for sea, which has no tile. */
type ReadSquare = ElevationSquareFile | null;

/** The heights at `coordinates`. Never rejects. */
export async function readHeights(
	coordinates: readonly Coordinate[],
	{ squares, inflate }: ElevationSquares,
	signal?: AbortSignal
): Promise<HeightsAnswer> {
	const around = coordinates.map(postsAround);
	const wanted = new Map<string, ElevationSquare>();
	for (const posts of around) {
		for (const post of posts === null ? [] : postsOf(posts)) {
			const { square } = placeOf(post);
			wanted.set(keyOf(square), square);
		}
	}
	if (wanted.size > MAXIMUM_SQUARES) return { status: 'tooLong' };
	const read = new Map<string, ReadSquare>();
	const outcomes = await Promise.all(
		[...wanted].map(async ([key, square]) => {
			const file = await squareOf(square, squares, inflate, signal);
			if (file !== undefined) read.set(key, file);
			return file !== undefined;
		})
	);
	if (signal?.aborted === true || outcomes.includes(false)) return { status: 'unavailable' };
	return {
		status: 'read',
		heights: around.map((posts) => {
			if (posts === null) return NaN;
			const height = heightBetween(posts, (post) => {
				const { square, index } = placeOf(post);
				const file = read.get(keyOf(square));
				// Sea is at sea level.
				return file === null || file === undefined ? 0 : heightAt(file, index);
			});
			return height ?? NaN;
		})
	};
}

/** One square as read, or `undefined` when it could not be. */
async function squareOf(
	square: ElevationSquare,
	squares: SquareSource,
	inflate: Inflate,
	signal: AbortSignal | undefined
): Promise<ReadSquare | undefined> {
	const outcome = await squares.square('elevation', squareTile(square), signal);
	if (outcome.status === 'absent') return null;
	if (outcome.status === 'unavailable') return undefined;
	const read = await readElevationSquare(outcome.file, inflate);
	// A file of another size would put its heights on the wrong posts.
	if (
		!read.ok ||
		read.square.rows !== ROWS_PER_SQUARE ||
		read.square.columns !== columnsPerSquare(square.row)
	) {
		return undefined;
	}
	return read.square;
}

function keyOf({ row, column }: ElevationSquare): string {
	return `${String(row)}/${String(column)}`;
}
