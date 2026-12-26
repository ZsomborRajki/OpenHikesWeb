import { describe, expect, it } from 'vitest';
import { framePadding, withBreathingRoom } from './framing.ts';

describe('framing a hike', () => {
	it('clears the panel and chart but leaves at least one pixel of map in each direction', () => {
		const covered = { top: 0, bottom: 200, left: 400, right: 0 };
		expect(framePadding(covered, 1200, 800)).toEqual({
			top: 16,
			bottom: 216,
			left: 416,
			right: 16
		});
		const narrow = framePadding(covered, 400, 180);
		expect(narrow.top + narrow.bottom).toBeCloseTo(179);
		expect(narrow.left + narrow.right).toBeCloseTo(399);
		expect(narrow.left / narrow.right).toBeCloseTo(416 / 16);
	});

	it('gives a subject room on every side, in proportion to its size', () => {
		const framed = withBreathingRoom({ south: 10, west: 20, north: 12, east: 24 });

		expect(framed.south).toBeCloseTo(9.7, 9);
		expect(framed.north).toBeCloseTo(12.3, 9);
		expect(framed.west).toBeCloseTo(19.4, 9);
		expect(framed.east).toBeCloseTo(24.6, 9);
	});

	it('gives a single point a frame with some size to it', () => {
		const framed = withBreathingRoom({ south: 47, west: 12, north: 47, east: 12 });

		expect(framed.north - framed.south).toBeCloseTo(0.01, 9);
		expect(framed.east - framed.west).toBeCloseTo(0.01, 9);
		expect((framed.north + framed.south) / 2).toBeCloseTo(47, 9);
	});

	it('stops at the poles', () => {
		const framed = withBreathingRoom({ south: -89.9, west: 0, north: 89.9, east: 1 });

		expect(framed.south).toBe(-90);
		expect(framed.north).toBe(90);
	});
});
