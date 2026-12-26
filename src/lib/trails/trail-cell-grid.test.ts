import { describe, expect, it } from 'vitest';
import { trailCells, nearbyCells } from './trail-cell-grid.ts';

const middle = { south: 0, west: 0, north: 0, east: 0 };

describe('the day hike grid', () => {
	it('looks around a middle past the date line and up to the last row', () => {
		const tiles = nearbyCells({ latitude: 90, longitude: 180 });
		expect(tiles.map((tile) => tile.x)).toEqual([1439, 0, 1, 1439, 0, 1]);
		expect(tiles.map((tile) => tile.y)).toEqual([718, 718, 718, 719, 719, 719]);
		expect(nearbyCells({ latitude: 0, longitude: 0 })).toHaveLength(9);
	});
	it('reads past all four edges in south to north order', () => {
		expect(trailCells([middle])).toEqual([
			{ zoom: 11, x: 719, y: 359 },
			{ zoom: 11, x: 720, y: 359 },
			{ zoom: 11, x: 719, y: 360 },
			{ zoom: 11, x: 720, y: 360 }
		]);
	});

	it('wraps and reads a shared column only once when split at the date line', () => {
		const cells = trailCells([
			{ ...middle, west: 179.99, east: 180 },
			{ ...middle, west: -180, east: -179.99 }
		]);
		expect(cells.map((cell) => cell.x)).toEqual([1439, 0, 1439, 0]);
	});

	it('widens longitude reach toward a pole and keeps the last row', () => {
		const cells = trailCells([{ ...middle, south: 90, north: 90 }]);
		expect(cells).toHaveLength(78);
		expect(cells.every((cell) => cell.y === 719)).toBe(true);
	});

	it.each([
		{ north: NaN },
		{ west: 2 },
		{ south: 1 },
		{ south: -91 },
		{ north: 91 },
		{ west: -180, east: 180 },
		{ east: 30, north: 1 },
		{ east: 1e30 },
		{ west: -1e30 }
	])('declines an invalid or oversized search %j', (changes) => {
		expect(trailCells([{ ...middle, ...changes }])).toEqual([]);
	});
});
