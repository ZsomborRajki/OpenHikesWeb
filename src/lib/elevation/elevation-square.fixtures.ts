//
// Squares of heights for the suites: the app's writer
// (ElevationSquareFile.swift:83-108), and the golden squares under
// `fixtures/`, which `scripts/square-fixtures.ts` cut from the server's
// around the golden hikes.
//

import { readdirSync, readFileSync } from 'node:fs';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import {
	InMemorySquareSource,
	squareKey,
	type HeldSquare
} from '#lib/tiles/adapters/in-memory-square-source.ts';
import { packedFile, varint } from '#lib/tiles/packed-bytes.fixtures.ts';
import type { SquareOutcome, SquareSource } from '#lib/tiles/square-source.ts';
import type { SquareSet, SquareTile } from '#lib/tiles/tile-manifest.ts';
import { readHeights, type HeightReader } from './elevation-loader.ts';
import { predicted, type ElevationSquareFile } from './elevation-square-file.ts';
import {
	columnsPerSquare,
	ROWS_PER_SQUARE,
	squareTile,
	type ElevationSquare
} from './elevation-square-grid.ts';

/**
 * Where the app's own reading of the heights was checked, all in the square
 * at row 338 and column 1543, north of the Königssee: on posts, between two
 * rows, and between two columns.
 */
export const PINNED_POINTS: readonly Coordinate[] = [
	{ latitude: 47.73, longitude: 12.95 },
	{ latitude: 47.7303, longitude: 12.95 },
	{ latitude: 47.73, longitude: 12.96 }
];

/** Where the golden squares are kept. */
export const GOLDEN_ELEVATION = new URL('./fixtures/', import.meta.url);
/** A golden square's file name: its tile's zoom, column and row. */
const GOLDEN_NAME = /^(\d+)-(\d+)-(\d+)\.bin$/;
const SIXTEEN_BITS = 65_536;

/** The file the golden square of `square` is kept in. */
export function goldenElevationFile(square: ElevationSquare): URL {
	const { zoom, x, y } = squareTile(square);
	return new URL(`${String(zoom)}-${String(x)}-${String(y)}.bin`, GOLDEN_ELEVATION);
}

/** The body the app writes for `square`: its size, then every post's low bytes, then its high. */
export function encodedElevationBody(square: ElevationSquareFile): Uint8Array {
	const { rows, columns, heights } = square;
	const count = rows * columns;
	const planes = new Uint8Array(count * 2);
	for (let index = 0; index < count; index += 1) {
		const residual = wrapped((heights[index] ?? 0) - predicted(heights, index, columns));
		const zigzag = residual < 0 ? -residual * 2 - 1 : residual * 2;
		planes[index] = zigzag % 256;
		planes[count + index] = Math.floor(zigzag / 256);
	}
	return Uint8Array.from([...varint(rows), ...varint(columns), ...planes]);
}

/** The file the app writes for `square`, packed when that makes it smaller. */
export function encodedElevationSquare(square: ElevationSquareFile): Uint8Array {
	return packedFile('OHEL', 1, encodedElevationBody(square));
}

/** The square at `square`'s size, each post's height from `height`, by its row and column in it. */
export function squareOfHeights(
	square: ElevationSquare,
	height: (row: number, column: number) => number
): ElevationSquareFile {
	const columns = columnsPerSquare(square.row);
	const heights = new Int16Array(ROWS_PER_SQUARE * columns);
	for (let row = 0; row < ROWS_PER_SQUARE; row += 1) {
		for (let column = 0; column < columns; column += 1) {
			heights[row * columns + column] = height(row, column);
		}
	}
	return { rows: ROWS_PER_SQUARE, columns, heights };
}

/** The golden squares, as files by `squareKey`. */
function goldenElevationSquares(): Record<string, Uint8Array> {
	const squares: Record<string, Uint8Array> = {};
	for (const name of readdirSync(GOLDEN_ELEVATION)) {
		const match = GOLDEN_NAME.exec(name);
		if (match === null) continue;
		const [, zoom, x, y] = match.map(Number);
		const tile = { zoom: zoom ?? 0, x: x ?? 0, y: y ?? 0 };
		const file = new URL(name, GOLDEN_ELEVATION);
		squares[squareKey('elevation', tile)] = new Uint8Array(readFileSync(file));
	}
	return squares;
}

/**
 * Reads heights from the golden squares, with each of `instead` held in place
 * of the square under its key. A square it holds nothing for could not be
 * read, rather than being sea: a suite never reads a height it did not mean to.
 */
export function goldenHeightReader(
	instead: Readonly<Record<string, HeldSquare>> = {}
): HeightReader {
	const squares = new HeldOnlySquareSource({ ...goldenElevationSquares(), ...instead });
	return (coordinates, signal) =>
		readHeights(coordinates, { squares, inflate: inflateRaw }, signal);
}

/** Squares held in memory, and nothing else: a square it does not hold is unavailable. */
class HeldOnlySquareSource implements SquareSource {
	readonly #held: Readonly<Record<string, HeldSquare>>;
	readonly #squares: InMemorySquareSource;

	constructor(held: Readonly<Record<string, HeldSquare>>) {
		this.#held = held;
		this.#squares = new InMemorySquareSource(held);
	}

	square(set: SquareSet, tile: SquareTile, signal?: AbortSignal): Promise<SquareOutcome> {
		if (!Object.hasOwn(this.#held, squareKey(set, tile))) {
			return Promise.resolve({ status: 'unavailable' });
		}
		return this.#squares.square(set, tile, signal);
	}

	readonly squares: SquareSource['squares'] = (set, tiles, signal) =>
		Promise.all(tiles.map((tile) => this.square(set, tile, signal)));
}

/** `value` wrapped into 16 signed bits, as the app's `&-` wraps it. */
function wrapped(value: number): number {
	const unsigned = ((value % SIXTEEN_BITS) + SIXTEEN_BITS) % SIXTEEN_BITS;
	return unsigned >= SIXTEEN_BITS / 2 ? unsigned - SIXTEEN_BITS : unsigned;
}
