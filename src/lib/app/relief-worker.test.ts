import type { ReliefGrid } from '#lib/tiles/relief-grid.ts';
import { describe, it, expect } from 'vitest';
import {
	squareOfHeights,
	encodedElevationSquare
} from '#lib/elevation/elevation-square.fixtures.ts';
import { UNKNOWN_HEIGHT } from '#lib/elevation/elevation-square-file.ts';
import { placeOf, postsAround, squareTile } from '#lib/elevation/elevation-square-grid.ts';
import { squaresFor } from '#lib/elevation/relief/elevation-mosaic.ts';
import { reliefFrame } from '#lib/elevation/relief/relief-frame.ts';
import { ReliefTiles } from '#lib/elevation/relief/relief-tiles.ts';
import { groundPixels } from '#lib/map/relief/ground-image.ts';
import { InMemorySquareSource, squareKey } from '#lib/tiles/adapters/in-memory-square-source.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';

describe('the terrain worker’s common elevation grid', () => {
	it('tapers the known margin into the next tile even when its entire core is missing', async () => {
		const west = reliefFrame({ zoom: 11, x: 1087, y: 715 });
		const east = reliefFrame({ ...west.tile, x: 1088 });
		const files: Record<string, Uint8Array | 'unavailable'> = {};
		for (const tile of [...squaresFor(west), ...squaresFor(east)]) {
			const key = squareKey('elevation', tile);
			files[key] =
				tile.x >= 1530
					? 'unavailable'
					: encodedElevationSquare(squareOfHeights({ row: tile.y, column: tile.x }, () => 1000));
		}
		const tiles = new ReliefTiles(
			{ squares: new InMemorySquareSource(files), inflate: inflateRaw },
			() => 'one'
		);
		const signal = new AbortController().signal;
		const left = (await tiles.tile(west.tile, signal)).grid;
		const right = (await tiles.tile(east.tile, signal)).grid;
		if (!left || !right) throw new Error('Missing border grid');
		const w = unpackGrid(left);
		const e = unpackGrid(right);
		expect(right.heights.some(Number.isFinite)).toBe(true);
		expect(w[left.side - 1]).toBe(1000);
		expect(e[0]).toBe(w[left.side - 1]);
		expect(e[right.side - 1]).toBe(0);
		expect(e.slice(32).some((h, i) => (i + 32) % right.side >= 32 && h !== 0)).toBe(false);
	});
	it.each([false, true])(
		'keeps high ground at zoom 11 with missing archive square = %s',
		async (outage) => {
			const west = reliefFrame({ zoom: 11, x: 1094, y: 715 });
			const east = reliefFrame({ ...west.tile, x: 1095 });
			const index = 2 * (west.margin + 127);
			const posts = postsAround({
				longitude: Number(west.east[index]) - 180,
				latitude: 90 - Number(west.south[index]) / 3600
			});
			if (!posts) throw new Error('Outside the test area');
			const missing = placeOf(posts.northWest);
			const files: Record<string, Uint8Array | 'unavailable'> = {};
			for (const tile of [...squaresFor(west), ...squaresFor(east)]) {
				const key = squareKey('elevation', tile);
				if (files[key]) continue;
				const square = squareOfHeights(
					{ row: tile.y, column: tile.x },
					(y, x) => 1000 + ((450 * y + x) % 51)
				);
				if (!outage && key === squareKey('elevation', squareTile(missing.square)))
					square.heights[missing.index] = UNKNOWN_HEIGHT;
				files[key] = encodedElevationSquare(square);
			}
			if (outage) files['elevation/12/1538/338'] = 'unavailable';
			const tiles = new ReliefTiles(
				{ squares: new InMemorySquareSource(files), inflate: inflateRaw },
				() => 'one'
			);
			for (const frame of [west, east]) {
				const { grid } = await tiles.tile(frame.tile, new AbortController().signal);
				if (!grid) throw new Error('No elevation grid');
				expect(grid.heights.some(Number.isNaN)).toBe(frame === west);
				const heights = unpackGrid(grid);
				if (outage && frame === west) {
					checkGap(grid, heights);
				} else expect(Math.min(...heights)).toBeGreaterThanOrEqual(1000);
				expect(Math.max(...heights)).toBeLessThanOrEqual(1050);
			}
		}
	);
});

function checkGap(grid: ReliefGrid, heights: Float32Array) {
	let missing = 0,
		steepest = 0,
		largestError = 0;
	for (const [i, h] of heights.entries()) {
		const original = Number(
			grid.heights[
				(grid.margin + Math.floor(i / grid.side)) * grid.width + grid.margin + (i % grid.side)
			]
		);
		if (Number.isNaN(original)) missing++;
		else largestError = Math.max(largestError, Math.abs(original - h));
		if (i % grid.side) steepest = Math.max(steepest, Math.abs(h - Number(heights[i - 1])));
		if (i >= grid.side) steepest = Math.max(steepest, Math.abs(h - Number(heights[i - grid.side])));
	}
	expect(missing).toBe(2472);
	expect(steepest).toBeLessThan(125);
	expect(largestError).toBeLessThan(1.01);
}

function unpackGrid(grid: ReliefGrid) {
	const pixels = groundPixels(grid);
	if (!pixels) throw new Error('The DEM was dropped');
	const heights = grid.heights.slice(0, grid.side * grid.side);
	for (let i = 0; i < heights.length; i++)
		heights[i] = Number(pixels[i * 4]) * 256 + Number(pixels[i * 4 + 1]) - 32768;
	return heights;
}
