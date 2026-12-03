import { describe, expect, it } from 'vitest';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { climbOf, heightsAlong, lineHeights, sampleIndexes } from './line-elevation.ts';

/** A line north along one meridian, a point every `spacing` degrees. */
function lineOf(count: number, spacing = 0.001): Coordinate[] {
	return Array.from({ length: count }, (_, index) => ({
		latitude: 47 + index * spacing,
		longitude: 12
	}));
}

describe('a line’s elevation', () => {
	it.each([0, 1, 200])('reads a line of %i points at every point', (count) => {
		expect(sampleIndexes(count)).toEqual(Array.from({ length: count }, (_, index) => index));
	});

	it('spreads 200 readings along a longer line, both ends among them', () => {
		const indexes = sampleIndexes(560);

		expect(indexes).toHaveLength(200);
		expect([indexes[0], indexes.at(-1)]).toEqual([0, 559]);
		expect(new Set(indexes).size).toBe(200);
	});

	it('rounds a reading on a half up, as the app’s stride does', () => {
		// 4 points read at 3: a step of 1.5, so the middle reading is at 1.5.
		expect(sampleIndexes(4, 3)).toEqual([0, 2, 3]);
		expect(sampleIndexes(5, 1)).toEqual([0, 1, 2, 3, 4]);
	});

	it('keeps the points read with their heights', () => {
		const line = lineOf(3);

		expect(lineHeights(line, [0, 2], [500, 510])).toEqual({
			pointCount: 3,
			readings: [
				{ index: 0, coordinate: line[0], height: 500 },
				{ index: 2, coordinate: line[2], height: 510 }
			]
		});
	});

	it.each([
		['one reading', [0], [500]],
		['a reading that is no number', [0, 1, 2], [500, Number.NaN, 510]],
		['fewer heights than points read', [0, 1, 2], [500, 520]],
		['a point the line does not have', [0, 5], [500, 520]]
	])('makes no climb of %s', (_, indexes, heights) => {
		expect(lineHeights(lineOf(3), indexes, heights)).toBeNull();
	});

	it('climbs and drops by the app’s 3 m runs, and knows the highest and lowest', () => {
		const samples = lineHeights(lineOf(6), [0, 1, 2, 3, 4, 5], [100, 150, 220, 180, 260, 240]);

		expect(samples && climbOf(samples)).toEqual({
			ascentMeters: 200,
			descentMeters: 60,
			highestMeters: 260,
			lowestMeters: 100
		});
	});

	it('puts a height on every point between two readings, by its distance along the line', () => {
		const line = [
			{ latitude: 47, longitude: 12 },
			{ latitude: 47.001, longitude: 12 },
			{ latitude: 47.004, longitude: 12 },
			{ latitude: 47.005, longitude: 12 }
		];
		const samples = lineHeights(line, [0, 3], [500, 600]);
		const heights = samples === null ? null : heightsAlong(samples, line);

		expect(heights?.map((height) => Math.round(height * 1e6) / 1e6)).toEqual([500, 520, 580, 600]);
	});

	it('spreads heights evenly between two readings at one spot', () => {
		const spot = { latitude: 47, longitude: 12 };
		const samples = lineHeights([spot, spot, spot], [0, 2], [500, 600]);

		expect(samples && heightsAlong(samples, [spot, spot, spot])).toEqual([500, 550, 600]);
	});

	it('gives no heights to a line that is not the line read', () => {
		const line = lineOf(3);
		const samples = lineHeights(line, [0, 2], [500, 600]);
		if (samples === null) throw new Error('Two readings make samples.');
		const moved = [...line];
		moved[2] = { latitude: 48, longitude: 12 };

		expect(heightsAlong(samples, lineOf(4))).toBeNull();
		expect(heightsAlong(samples, moved)).toBeNull();
		expect(heightsAlong(samples, lineOf(3))?.[1]).toBeCloseTo(550, 6);
	});
});
