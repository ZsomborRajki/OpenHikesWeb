import { describe, expect, it } from 'vitest';
import type { RouteProfile } from '#lib/hikes/route-profile.ts';
import {
	cutX,
	draggedMeters,
	HANDLE_WIDTH,
	keyedMeters,
	silhouette
} from './trim-chart-geometry.ts';

/** A line 1 km long, up from 500 m to 600 m and back down. */
const PROFILE: RouteProfile = {
	samples: [0, 500, 1000].map((distanceMeters) => ({
		distanceMeters,
		elevationMeters: distanceMeters === 500 ? 600 : 500,
		coordinate: { latitude: 47, longitude: 12 }
	})),
	startMeters: 0,
	endMeters: 1000,
	minimumMeters: 500,
	maximumMeters: 600
};

/** The points of a path, as [x, y] pairs. */
function pointsOf(path: string): number[][] {
	return [...path.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
}

describe('the trim chart’s layout', () => {
	it('stands each cut between the handles’ widths, along the line', () => {
		const width = 2 * HANDLE_WIDTH + 200;

		expect(cutX(0, 1000, width)).toBe(HANDLE_WIDTH);
		expect(cutX(250, 1000, width)).toBe(HANDLE_WIDTH + 50);
		expect(cutX(1000, 1000, width)).toBe(HANDLE_WIDTH + 200);
		expect(cutX(2000, 1000, width)).toBe(HANDLE_WIDTH + 200);
		expect(cutX(10, 0, width)).toBe(HANDLE_WIDTH);
	});

	it('moves a cut as far along the line as the pointer moved across it, from where it was taken', () => {
		const width = 2 * HANDLE_WIDTH + 200;

		expect(draggedMeters(300, 20, 1000, width)).toBe(400);
		expect(draggedMeters(300, -40, 1000, width)).toBe(100);
	});

	it('moves a cut by a fiftieth of the line an arrow, a tenth a page, and to either end', () => {
		expect(keyedMeters('ArrowRight', 300, 1000)).toBe(320);
		expect(keyedMeters('ArrowUp', 300, 1000)).toBe(320);
		expect(keyedMeters('ArrowLeft', 300, 1000)).toBe(280);
		expect(keyedMeters('ArrowDown', 300, 1000)).toBe(280);
		expect(keyedMeters('PageUp', 300, 1000)).toBe(400);
		expect(keyedMeters('PageDown', 300, 1000)).toBe(200);
		expect(keyedMeters('Home', 300, 1000)).toBe(0);
		expect(keyedMeters('End', 300, 1000)).toBe(1000);
		expect(keyedMeters('Enter', 300, 1000)).toBeNull();
		expect(keyedMeters('constructor', 300, 1000)).toBeNull();
	});

	it('draws the heights with the lowest a quarter of the way up, read at even steps', () => {
		const points = pointsOf(silhouette(PROFILE, 1000, 2 * HANDLE_WIDTH + 200, 100));

		// From the bottom left, along the top, to the bottom right.
		expect(points.at(0)).toEqual([HANDLE_WIDTH, 100]);
		expect(points.at(1)).toEqual([HANDLE_WIDTH, 75]);
		// The summit, half way along, at the top.
		expect(Math.min(...points.map(([, y]) => y ?? Infinity))).toBeLessThan(1);
		expect(points.at(-2)).toEqual([HANDLE_WIDTH + 200, 75]);
		expect(points.at(-1)).toEqual([HANDLE_WIDTH + 200, 100]);
		expect(points).toHaveLength(100 + 2);
	});

	it('draws a level band for a line with no heights, or with no climb to draw', () => {
		const band = `M${String(HANDLE_WIDTH)},25 H${String(HANDLE_WIDTH + 200)} V75 H${String(HANDLE_WIDTH)} Z`;
		const width = 2 * HANDLE_WIDTH + 200;

		expect(silhouette(null, 1000, width, 100)).toBe(band);
		expect(silhouette({ ...PROFILE, maximumMeters: 500 }, 1000, width, 100)).toBe(band);
		expect(silhouette(PROFILE, 0, width, 100)).toBe(band);
	});
});
