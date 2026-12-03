import { describe, expect, it } from 'vitest';
import { movedBy, nudged, nudgeFor, pressesMap, stepFor, uncoveredMiddle } from './map-keys.ts';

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

	it('steps a handle on for Right and Up, back for Left and Down, and for no other key', () => {
		expect(
			['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'Home', 'toString'].map(stepFor)
		).toEqual([1, 1, -1, -1, null, null]);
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

	it('moves a marker by a key no further than the edge of what the panel leaves uncovered', () => {
		const size = { width: 1000, height: 800 };
		const panel = { top: 0, right: 0, bottom: 0, left: 400 };

		expect(nudged({ x: 600, y: 400 }, { x: 50, y: -50 }, size, panel)).toEqual({ x: 650, y: 350 });
		expect(nudged({ x: 970, y: 20 }, { x: 50, y: -50 }, size, panel)).toEqual({ x: 984, y: 16 });
		expect(nudged({ x: 430, y: 780 }, { x: -50, y: 50 }, size, panel)).toEqual({ x: 416, y: 784 });
	});

	it('moves a marker out of sight only back towards it', () => {
		const size = { width: 1000, height: 800 };
		const panel = { top: 0, right: 0, bottom: 0, left: 400 };

		expect(nudged({ x: 200, y: 400 }, { x: -10, y: 0 }, size, panel)).toEqual({ x: 200, y: 400 });
		expect(nudged({ x: 200, y: 400 }, { x: 10, y: 0 }, size, panel)).toEqual({ x: 210, y: 400 });
		expect(nudged({ x: 600, y: 900 }, { x: 0, y: 10 }, size, panel)).toEqual({ x: 600, y: 900 });
		expect(nudged({ x: 600, y: 900 }, { x: 0, y: -10 }, size, panel)).toEqual({ x: 600, y: 890 });
	});
});
