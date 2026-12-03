import { describe, expect, it } from 'vitest';
import { movedBy, nudgeFor, pressesMap, uncoveredMiddle } from './map-keys.ts';

describe('map keys', () => {
	it('moves a marker ten pixels the way an arrow points, and fifty with Shift', () => {
		expect(nudgeFor('ArrowUp', false)).toEqual({ x: 0, y: -10 });
		expect(nudgeFor('ArrowDown', false)).toEqual({ x: 0, y: 10 });
		expect(nudgeFor('ArrowLeft', true)).toEqual({ x: -50, y: 0 });
		expect(nudgeFor('ArrowRight', true)).toEqual({ x: 50, y: 0 });
	});

	it('moves a marker for no other key', () => {
		expect(nudgeFor('Enter', false)).toBeNull();
		expect(nudgeFor('toString', false)).toBeNull();
	});

	it('presses the map for Enter and Space alone', () => {
		expect(['Enter', ' ', 'a', 'Tab'].map(pressesMap)).toEqual([true, true, false, false]);
	});

	it('finds the middle of what the panel leaves uncovered', () => {
		expect(uncoveredMiddle(1440, 900, { top: 0, right: 0, bottom: 0, left: 384 })).toEqual({
			x: 912,
			y: 450
		});
		expect(uncoveredMiddle(400, 800, { top: 0, right: 0, bottom: 360, left: 0 })).toEqual({
			x: 200,
			y: 220
		});
	});

	it('finds the corner of a map the panel covers whole', () => {
		expect(uncoveredMiddle(100, 100, { top: 0, right: 0, bottom: 0, left: 120 })).toEqual({
			x: 120,
			y: 50
		});
	});

	it('moves a point by an offset', () => {
		expect(movedBy({ x: 3, y: 4 }, { x: -10, y: 0 })).toEqual({ x: -7, y: 4 });
	});
});
