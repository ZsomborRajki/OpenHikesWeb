// RouteSquareGrid.swift and SquareArchive.swift. Storage zoom is the
// shallowest power of two that can hold every column, not the camera zoom.
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';
import { mapZoom } from '../style/zoom-curves.ts';

const LEVELS = [
	{ first: 14, side: 0.25, zoom: 11 },
	{ first: 12, side: 0.5, zoom: 10 },
	{ first: 10, side: 1, zoom: 9 },
	{ first: 7, side: 4, zoom: 7 }
];

function latitude(fraction: number): number {
	return (Math.atan(Math.sinh(Math.PI * (1 - 2 * fraction))) * 180) / Math.PI;
}

// A tile's border includes the stroke that reaches it from the next square.
export const EXTENT = 4096;
export const BUFFER = 64;
export function squaresFor({ zoom, x, y }: SquareTile): SquareTile[] {
	const level = LEVELS.find(({ first }) => zoom >= mapZoom(first));
	if (!level) return [];
	const count = 2 ** zoom;
	const columns = 360 / level.side;
	const border = BUFFER / EXTENT;
	const first = Math.floor(((x - border) * columns) / count);
	const last = Math.floor(((x + 1 + border) * columns) / count);
	const south = Math.floor((latitude((y + 1 + border) / count) + 90) / level.side);
	const north = Math.floor((latitude((y - border) / count) + 90) / level.side);
	const tiles: SquareTile[] = [];
	for (let row = south; row <= north; row++) {
		for (let column = first; column <= last; column++) {
			tiles.push({ zoom: level.zoom, x: (column + columns) % columns, y: row });
		}
	}
	return tiles;
}
