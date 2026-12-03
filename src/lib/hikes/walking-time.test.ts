import { describe, expect, it } from 'vitest';
import { walkingTimeSeconds } from './walking-time.ts';

const HOUR = 3600;

describe('the DIN 33466 walking time', () => {
	it('counts a climb in full and the flat at half when the climb takes longer', () => {
		// Up 3 h 20, along 2 h: 3 h 20 and an hour.
		expect(walkingTimeSeconds(8000, 1000, 0)).toBeCloseTo(4 * HOUR + 20 * 60, 3);
	});

	it('is four kilometers an hour on the flat', () => {
		expect(walkingTimeSeconds(12_000, 0, 0)).toBe(3 * HOUR);
		expect(walkingTimeSeconds(12_000)).toBe(3 * HOUR);
	});

	it('counts a descent at five hundred meters an hour', () => {
		// Down 2 h, along 1 h: 2 h 30.
		expect(walkingTimeSeconds(4000, 0, 1000)).toBe(2 * HOUR + 30 * 60);
	});

	it('counts the flat in full and the climb at half on a gentle route', () => {
		// Along 4 h, up and down 2 h: 5 h.
		expect(walkingTimeSeconds(16_000, 300, 500)).toBe(5 * HOUR);
	});

	it('counts a figure that is negative or no number as nothing', () => {
		expect(walkingTimeSeconds(-5, Number.NaN, Number.POSITIVE_INFINITY)).toBe(0);
		expect(walkingTimeSeconds(0, 0, 0)).toBe(0);
	});
});
