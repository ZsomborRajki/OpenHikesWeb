import { describe, expect, it } from 'vitest';
import { squareOfHeights } from '../elevation-square.fixtures.ts';
import { heightAt, UNKNOWN_HEIGHT } from '../elevation-square-file.ts';
import { heightBetween, placeOf, postsAround, squareTile } from '../elevation-square-grid.ts';
import { sampledHeights, squareId, squaresFor } from './elevation-mosaic.ts';
import { reliefFrame } from './relief-frame.ts';
import { tileAt } from './relief.fixtures.ts';

describe('the terrain sampling grid', () => {
	it('holds the zoom 14 grid as the map gets closer and supersamples only the widest view', () => {
		const wide = reliefFrame(tileAt(11));
		expect(wide.side).toBe(256);
		expect(wide.fine).toBe(2);
		expect(wide.south.length).toBe(2 * wide.width);
		const native = reliefFrame(tileAt(14));
		expect(native.side).toBe(256);
		for (const zoom of [15, 16, 17, 18, 19]) {
			const frame = reliefFrame(tileAt(zoom));
			expect(frame.side * 2 ** zoom).toBe(native.world);
			expect(frame.fine).toBe(1);
		}
	});

	it('wraps its western margin onto the last square and its eastern one onto the first', () => {
		for (const longitude of [-180, 179.99999]) {
			const frame = reliefFrame(tileAt(11, 0, longitude));
			const squares = squaresFor(frame);
			expect(new Set(squares.map((t) => t.x))).toEqual(
				new Set(longitude === -180 ? [2879, 0, 1] : [2878, 2879, 0])
			);
			expect(new Set(squares.map(squareId)).size).toBe(squares.length);
			const files = new Map(squares.map((t) => [squareId(t), null]));
			expect(sampledHeights(frame, files).every((v) => v === 0)).toBe(true);
		}
	});
	it('never asks outside the grid at the northern and southern limits of Mercator', () => {
		for (const y of [0, 16383]) {
			const frame = reliefFrame({ zoom: 14, x: 10, y });
			expect(frame.margin).toBeGreaterThan(60);
			expect(frame.metersPerSample[0]).toBeGreaterThan(0);
			expect(squaresFor(frame).every((t) => t.y >= 0 && t.y < 1440)).toBe(true);
		}
	});
	it.each([50, -50, 60, 70, 80, 85])(
		'reads each row at its own spacing across the %i° band',
		(latitude) => {
			const frame = reliefFrame(tileAt(15, latitude));
			const files = new Map(
				squaresFor(frame).map((tile) => [
					squareId(tile),
					squareOfHeights({ row: tile.y, column: tile.x }, (y, x) => x + 2 * y)
				])
			);
			expect(new Set([...files.values()].map((f) => f.columns)).size).toBe(2);
			const grid = sampledHeights(frame, files);
			expect(grid.every(Number.isFinite)).toBe(true);
			const column = frame.margin;
			const longitude = Number(frame.east[column]) - 180;
			let acrossBand = false;
			for (const [row, south] of frame.south.entries()) {
				const posts = postsAround({ latitude: 90 - south / 3600, longitude });
				if (!posts || posts.northWest.column === posts.southWest.column) continue;
				acrossBand = true;
				const height = heightBetween(posts, (post) => {
					const { square, index } = placeOf(post);
					const file = files.get(squareId(squareTile(square)));
					return file ? heightAt(file, index) : null;
				});
				expect(height).not.toBeNull();
				expect(grid[row * frame.width + column]).toBeCloseTo(Number(height), 3);
			}
			expect(acrossBand).toBe(true);
		}
	);
	it('keeps an unknown height and a missing square distinct from the open sea', () => {
		const frame = reliefFrame(tileAt(17));
		const tiles = squaresFor(frame);
		const unknown = new Map(
			tiles.map((t) => [
				squareId(t),
				squareOfHeights({ row: t.y, column: t.x }, () => UNKNOWN_HEIGHT)
			])
		);
		expect(sampledHeights(frame, new Map()).every(Number.isNaN)).toBe(true);
		expect(sampledHeights(frame, unknown).every(Number.isNaN)).toBe(true);
	});
});
