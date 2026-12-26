import { describe, it, expect } from 'vitest';
import { distanceMeters, pathLengthMeters, EARTH_RADIUS_METERS } from '#lib/general/geodesy.ts';
import { asStroke, looseCuts, StrokeLine } from './trail-stroke.ts';
import { ridge, stroke } from './trail-stroke.fixtures.ts';

describe('the geometry of a stroke', () => {
	const a = ridge(47.7),
		b = ridge(47.7 + (1000 * 180) / (Math.PI * EARTH_RADIUS_METERS));
	it('gives a finger a minimum reach and ignores slips', () => {
		expect(asStroke([a, b], 3)?.reach).toBe(25);
		expect(asStroke([a, b], NaN)?.reach).toBe(25);
		expect(asStroke([a, b], 120)?.reach).toBe(120);
		expect(asStroke([a], 40)).toBeNull();
		expect(asStroke([a, ridge(47.7, 10)], 40)).toBeNull();
	});
	it('samples evenly, keeping both ends even at the limit', () => {
		const line = new StrokeLine([a, b]);
		const points = line.samples(100);
		expect(points).toHaveLength(11);
		expect(points[0]).toEqual(a);
		expect(points.at(-1)).toEqual(b);
		for (const [i, p] of points.entries()) expect(distanceMeters(a, p)).toBeCloseTo(i * 100, 1);
		expect(line.samples(10, 21)).toHaveLength(21);
		expect(line.samples(10, 21).at(-1)).toEqual(b);
		expect(new StrokeLine([a, a]).samples(10)).toEqual([a]);
	});
	it('keeps corners, drops the wobble and widens the tolerance until the stops fit', () => {
		expect(
			looseCuts([a, ridge(47.702, 245), ridge(47.705, 600), ridge(47.707, 340), b], 40)
		).toEqual([0, 2, 4]);
		const zig = stroke(
			Array.from({ length: 21 }, (_, i) => ridge(47.718 + i * 0.002, i % 2 ? 400 : 0))
		).coordinates;
		const cuts = looseCuts(zig, 40);
		expect(cuts.length).toBeLessThanOrEqual(8);
		expect(cuts[0]).toBe(0);
		expect(cuts.at(-1)).toBe(zig.length - 1);
	});
	it('shares the exact cut and keeps each point inside it once', () => {
		const mid = ridge(47.704);
		const line = new StrokeLine([a, mid, b]);
		const before = line.stretch(0, 370),
			after = line.stretch(370, line.length);
		expect(before.at(-1)).toEqual(after[0]);
		expect(after.slice(1)).toEqual([mid, b]);
		expect(pathLengthMeters(before) + pathLengthMeters(after)).toBeCloseTo(1000, 3);
	});
});
