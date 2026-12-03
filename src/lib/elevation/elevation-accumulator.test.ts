import { describe, expect, it } from 'vitest';
import { ElevationAccumulator } from './elevation-accumulator.ts';

function climbOf(heights: readonly (number | null | undefined)[]): ElevationAccumulator {
	const accumulator = new ElevationAccumulator();
	for (const height of heights) accumulator.record(height);
	return accumulator;
}

describe('the elevation accumulator', () => {
	it('counts terrain larger than the deadband exactly', () => {
		const climb = climbOf([100, 150, 220, 180, 260, 240]);

		expect([climb.gainMeters, climb.lossMeters]).toEqual([200, 60]);
	});

	it('reads jitter about one height as no climb', () => {
		const climb = climbOf(
			Array.from({ length: 1000 }, (_, index) => 600 + (index % 2 === 0 ? 1 : -1))
		);

		expect(climb.gainMeters).toBeLessThanOrEqual(2);
		expect(climb.lossMeters).toBeLessThanOrEqual(2);
	});

	it('counts a steady climb in full', () => {
		const climb = climbOf(Array.from({ length: 1000 }, (_, index) => 500 + index));

		expect([climb.gainMeters, climb.lossMeters]).toEqual([999, 0]);
	});

	it('does not split a climb at a dip shallower than the deadband', () => {
		const climb = climbOf([500, 520, 518, 540]);

		expect([climb.gainMeters, climb.lossMeters]).toEqual([40, 0]);
	});

	it('measures a committed climb to its top', () => {
		const climb = climbOf([500, 600, 599, 590]);

		expect([climb.gainMeters, climb.lossMeters]).toEqual([100, 10]);
	});

	it('counts a climb in progress before it turns', () => {
		expect(climbOf([500, 510, 520]).gainMeters).toBe(20);
	});

	it('counts a descent as it counts a climb', () => {
		const climb = climbOf([900, 800, 802, 750]);

		expect([climb.gainMeters, climb.lossMeters]).toEqual([0, 150]);
	});

	it.each([
		[2.9, 0],
		[3, 3]
	])('counts a reversal of %d m as %d m once it reaches the deadband', (drop, loss) => {
		const climb = climbOf([500, 510, 510 - drop]);

		expect([climb.gainMeters, climb.lossMeters]).toEqual([10, loss]);
	});

	it('passes over a height that is no number, as over a missing one', () => {
		const climb = climbOf([Number.NaN, 500, Number.POSITIVE_INFINITY, 600, null, 550]);

		expect(climb.count).toBe(3);
		expect([climb.minimumMeters, climb.maximumMeters]).toEqual([500, 600]);
		expect([climb.gainMeters, climb.lossMeters]).toEqual([100, 50]);
	});

	it('leaves the step across a pause out, and counts the runs either side of it', () => {
		const climb = new ElevationAccumulator();
		for (const height of [500, 540]) climb.record(height);
		climb.endRun();
		for (const height of [900, 880, 905]) climb.record(height);

		expect([climb.gainMeters, climb.lossMeters]).toEqual([65, 20]);
		expect([climb.minimumMeters, climb.maximumMeters]).toEqual([500, 905]);
		expect(climbOf([500, 540, 900, 880, 905]).gainMeters).toBe(425);
	});

	it('has nothing to report of no heights, and no change of one', () => {
		const none = climbOf([Number.NaN, undefined]);

		expect([none.count, none.minimumMeters, none.maximumMeters, none.hasChange]).toEqual([
			0,
			null,
			null,
			false
		]);
		expect(climbOf([500]).hasChange).toBe(false);
		expect(climbOf([500, 500]).hasChange).toBe(true);
	});
});
