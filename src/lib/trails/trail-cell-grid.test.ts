import { describe, expect, it } from 'vitest';
import { trailCells } from './trail-cell-grid.ts';

const middle = { south: 0, west: 0, north: 0, east: 0 };

describe('the day hike grid', () => {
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
