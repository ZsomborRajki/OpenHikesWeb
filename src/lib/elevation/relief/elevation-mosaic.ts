// ElevationMosaic.swift. Read only the squares intersecting the grid,
// including the one post east and south needed for bilinear interpolation.
// Keep eastings unwrapped until looking up a square across the date line.
import { heightAt } from '../elevation-square-file.ts';
import {
	columnsPerSquare,
	ROWS_PER_SQUARE,
	SQUARES_PER_DEGREE,
	squareTile
} from '../elevation-square-grid.ts';
import type { ReadSquare } from '../elevation-loader.ts';
import type { ReliefFrame } from './relief-frame.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';

const COLUMNS = 360 * SQUARES_PER_DEGREE;

function wrapped(column: number): number {
	return ((column % COLUMNS) + COLUMNS) % COLUMNS;
}

export function squareId({ x, y }: SquareTile): number {
	return y * COLUMNS + x;
}

export function squaresFor({ east, south }: ReliefFrame): SquareTile[] {
	const north = Math.floor((south[0] ?? 0) / ROWS_PER_SQUARE);
	const last = Math.floor(((south.at(-1) ?? 0) + 1) / ROWS_PER_SQUARE);
	const wanted: SquareTile[] = [];
	for (let row = north; row <= last; row++) {
		const west = Math.floor((east[0] ?? 0) * SQUARES_PER_DEGREE);
		const end = Math.floor((east.at(-1) ?? 0) * SQUARES_PER_DEGREE + 1 / columnsPerSquare(row));
		for (let col = west; col <= end; col++) {
			wanted.push(squareTile({ row, column: wrapped(col) }));
		}
	}
	return wanted;
}

type Files = ReadonlyMap<number, ReadSquare>;

// Reuse the spacing and the file lookup across a row. A null file is
// the archive's empty sea. A failed read or an unknown post stays a hole.
function rowReader(files: Files, post: number) {
	const row = Math.floor(post / ROWS_PER_SQUARE);
	const columns = columnsPerSquare(row);
	const perDegree = columns * SQUARES_PER_DEGREE;
	const start = (post % ROWS_PER_SQUARE) * columns;
	function height(column: number): number {
		const x = Math.floor(column / columns);
		const file = files.get(row * COLUMNS + wrapped(x));
		if (file === null) return 0;
		return file ? (heightAt(file, start + column - x * columns) ?? NaN) : NaN;
	}
	return (degrees: number) => {
		const column = degrees * perDegree;
		const west = Math.floor(column);
		const left = height(west);
		return left + (height(west + 1) - left) * (column - west);
	};
}

export function sampledHeights(
	{ width, east, south, fine }: ReliefFrame,
	files: Files
): Float32Array {
	const result = new Float32Array(width * width);
	const share = 1 / (fine * fine);
	for (const [row, position] of south.entries()) {
		const post = Math.floor(position);
		const start = Math.floor(row / fine) * width;
		const top = rowReader(files, post);
		const bottom = rowReader(files, post + 1);
		for (let column = 0; column < width; column++) {
			let sum = 0;
			for (let i = 0; i < fine; i++) {
				const degrees = east[column * fine + i] ?? NaN;
				const north = top(degrees);
				sum += north + (bottom(degrees) - north) * (position - post);
			}
			const at = start + column;
			result[at] = (result[at] ?? 0) + sum * share;
		}
	}
	return result;
}
