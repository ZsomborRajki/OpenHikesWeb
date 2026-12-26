// TrailCellGrid.swift and DegreeGrid.swift. Each day hike is filed once,
// at its box's center, so the search has to read past its own edges.

import type { Bounds, Coordinate } from '#lib/general/geodesy.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';

// TrailCellGrid's longest diagonal and half of it with the app's slack
// for flattening the Earth. Use the poleward edge for longitude reach.
export const MAXIMUM_SPAN_METERS = 20_000;
const LATITUDE_REACH = ((MAXIMUM_SPAN_METERS / 2) * 1.05) / 110_000;
const MINIMUM_COSINE = 0.01;
const CELLS_PER_DEGREE = 4;
const COLUMNS = 360 * CELLS_PER_DEGREE;
const ROWS = 180 * CELLS_PER_DEGREE;
// TrailCellLibrary declines searches past this many, even near a pole.
const MAXIMUM_CELLS = 480;

function row(latitude: number): number {
	return Math.min(ROWS - 1, Math.floor((latitude + 90) * CELLS_PER_DEGREE));
}

/** The app splits a search at the date line before asking for its cells. */
export function trailCells(boxes: readonly Bounds[]): SquareTile[] {
	const tiles = new Map<number, SquareTile>();
	for (const box of boxes) {
		if (!isOrdered(box)) return [];
		const { south, west, north, east } = box;
		const bottom = Math.max(-90, south - LATITUDE_REACH);
		const top = Math.min(90, north + LATITUDE_REACH);
		const reach =
			LATITUDE_REACH /
			Math.max(
				MINIMUM_COSINE,
				Math.cos((Math.max(Math.abs(bottom), Math.abs(top)) * Math.PI) / 180)
			);
		const first = Math.floor((west - reach + 180) * CELLS_PER_DEGREE);
		const last = Math.floor((east + reach + 180) * CELLS_PER_DEGREE);
		if (
			!Number.isSafeInteger(first) ||
			!Number.isSafeInteger(last) ||
			last - first >= MAXIMUM_CELLS
		)
			return [];
		for (let y = row(bottom); y <= row(top); y += 1) {
			for (let column = first; column <= last; column += 1) {
				const x = ((column % COLUMNS) + COLUMNS) % COLUMNS;
				tiles.set(y * COLUMNS + x, { zoom: 11, x, y });
				if (tiles.size > MAXIMUM_CELLS) return [];
			}
		}
	}
	return [...tiles.values()];
}

function isOrdered({ south, west, north, east }: Bounds): boolean {
	return (
		[south, west, north, east].every(Number.isFinite) &&
		south <= north &&
		west <= east &&
		south >= -90 &&
		north <= 90
	);
}

export function centerCell({ latitude, longitude }: Coordinate): SquareTile {
	return {
		zoom: 11,
		x: Math.floor((longitude + 180) * CELLS_PER_DEGREE) % COLUMNS,
		y: row(latitude)
	};
}

// A small edit or rounding the link's hint can put a middle over a
// cell edge. Check the eight neighbors too, wrapping only longitude.
export function nearbyCells(coordinate: Coordinate): SquareTile[] {
	const { x: column, y: center } = centerCell(coordinate);
	const tiles: SquareTile[] = [];
	for (let y = Math.max(0, center - 1); y <= Math.min(ROWS - 1, center + 1); y++) {
		for (let x = column - 1; x <= column + 1; x++)
			tiles.push({ zoom: 11, x: (x + COLUMNS) % COLUMNS, y });
	}
	return tiles;
}
