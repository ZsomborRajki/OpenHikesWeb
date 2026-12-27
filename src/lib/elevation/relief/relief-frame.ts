// ReliefHeights.swift. Zoom, not the tile, fixes the sampling grid. At
// zoom 14 it is already as fine as the underlying 30 m Copernicus posts.
import { RELIEF_MIN_ZOOM, RELIEF_TILE_SIZE } from '#lib/tiles/relief-grid.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';
import {
	postsPerDegreeOfLongitude,
	POSTS_PER_DEGREE_OF_LATITUDE
} from '../elevation-square-grid.ts';
import { BROAD_REACH, reach } from './smoothing.ts';

const NATIVE_ZOOM = 14;
const EARTH_CIRCUMFERENCE = 40075016.68557849;
const GENERALIZATION = [1.3, 1.1, 0.9];

function latitude(position: number): number {
	const y = Math.max(0, Math.min(1, position));
	return (180 / Math.PI) * Math.atan(Math.sinh(Math.PI * (1 - 2 * y)));
}

// The post spacing changes at bands of latitude. A row computes its own
// smoothing radius so that two overlapping tiles see identical slopes.
function rows(tile: SquareTile, side: number, margin: number) {
	const world = side * 2 ** tile.zoom;
	const width = side + 2 * margin;
	const across = new Float64Array(width);
	const down = new Float64Array(width);
	const metersPerSample = new Float32Array(width);
	const least = GENERALIZATION[tile.zoom - RELIEF_MIN_ZOOM] ?? 0.7;
	let radius = 0;
	for (let row = 0; row < width; row++) {
		const lat = latitude((tile.y * side + row - margin + 0.5) / world);
		const cosine = Math.cos((lat * Math.PI) / 180);
		const posts = postsPerDegreeOfLongitude(Math.floor(lat));
		metersPerSample[row] = (EARTH_CIRCUMFERENCE * cosine) / world;
		const horizontal = Math.max(least, world / (720 * posts));
		const vertical = Math.max(least, world / (720 * POSTS_PER_DEGREE_OF_LATITUDE * cosine));
		across[row] = horizontal;
		down[row] = vertical;
		radius = Math.max(radius, reach(Math.max(horizontal, vertical)));
	}
	return { tile, side, margin, width, world, radius, across, down, metersPerSample };
}

export function reliefFrame(tile: SquareTile) {
	const side = Math.max(4, RELIEF_TILE_SIZE / 2 ** Math.max(0, tile.zoom - NATIVE_ZOOM));
	let frame = rows(tile, side, 0);
	// A deeper margin can itself need more rows near the poles. Leave
	// four further samples for the slope and the image interpolation.
	for (let pass = 0; pass < 4; pass++) {
		const margin = frame.radius + BROAD_REACH + 4;
		if (margin <= frame.margin) break;
		frame = rows(tile, side, margin);
	}
	const { world, width, margin } = frame;
	// At the widest scale take four readings per sample to catch narrow ridges.
	const fine = tile.zoom < 12 ? 2 : 1;
	const positions = { length: width * fine };
	const east = Float64Array.from(
		positions,
		(_, i) => ((tile.x * side - margin + (i + 0.5) / fine) / world) * 360
	);
	const south = Float64Array.from(positions, (_, i) => {
		const lat = latitude((tile.y * side - margin + (i + 0.5) / fine) / world);
		return (90 - lat) * POSTS_PER_DEGREE_OF_LATITUDE;
	});
	return { ...frame, east, south, fine };
}

export type ReliefFrame = ReturnType<typeof reliefFrame>;
