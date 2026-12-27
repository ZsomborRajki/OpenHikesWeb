import { describe, expect, it } from 'vitest';
import { METERS_PER_FOOT } from '#lib/general/units.ts';
import { contours } from './contours.ts';
import { surface } from './relief.fixtures.ts';

describe('the contour lines', () => {
	it('draws no contours on the first shaded zoom, flat ground or a missing patch', () => {
		expect(
			contours(
				surface((x) => x * 50, 11),
				false
			)
		).toEqual([]);
		expect(
			contours(
				surface(() => 100),
				true
			)
		).toEqual([]);
		expect(
			contours(
				surface((x) => (x === 16 ? NaN : x < 16 ? 91 : 101)),
				false
			)
		).toEqual([]);
	});
	it.each([
		[12, 100, 5, 400],
		[13, 50, 4, 200],
		[14, 20, 5, 80],
		[15, 10, 5, 40],
		[19, 10, 5, 40]
	] as const)(
		'uses the native metric and feet intervals at zoom %i',
		(zoom, meters, index, feet) => {
			for (const isFeet of [false, true]) {
				const every = isFeet ? feet : meters;
				const step = every * (isFeet ? METERS_PER_FOOT : 1);
				const lines = contours(
					surface((x) => (step * (x + 0.5)) / 4, zoom),
					isFeet
				);
				const above = lines.filter((line) => line.height > 0);
				const [first] = above;
				if (!first) throw new Error('No contours above sea level.');
				expect(first.height).toBe(every);
				expect(above.find((line) => line.index)?.height).toBe(every * (isFeet ? 5 : index));
				expect(first.closed).toBe(false);
				expect(first.points[0]?.x).toBeCloseTo(32, 3);
				expect(first.points[0]?.y).toBeLessThan(0);
				expect(first.points.at(-1)?.y).toBeGreaterThan(256);
				expect(lines.some((line) => line.height === -every)).toBe(true);
			}
		}
	);
	it('discards one-post loops but follows a hill continuously around its summit', () => {
		const hill = surface((x, y) => Math.max(1, 101 - 5 * Math.hypot(x - 16, y - 16)));
		const lines = contours(hill, false);
		expect(lines.map((line) => line.height).sort()).toEqual([20, 40, 60, 80]);
		expect(lines.every((line) => line.closed && line.points.length >= 10)).toBe(true);
	});
	it.each([19, 1])('keeps the high or low middle connected at a saddle of depth %i', (low) => {
		const grid = surface((x, y) => {
			if (x < 0 || x > 1 || y < 0 || y > 1) return NaN;
			return x === y ? 24 : low;
		});
		const lines = contours(grid, false);
		expect(lines).toHaveLength(2);
		expect(lines.every((l) => l.points.length === 2)).toBe(true);
		const north = lines.find((l) => l.points[0]?.y === 4);
		expect(north?.points[1]?.x).toBe(low === 19 ? 12 : 4);
	});
	it('stops tracing a damaged square whose adjacent posts differ by kilometers', () => {
		expect(
			contours(
				surface((x, y) => ((x + y) % 2 ? 30000 : -30000)),
				false
			)
		).toEqual([]);
	});
});
