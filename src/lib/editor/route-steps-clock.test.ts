import { describe, expect, it } from 'vitest';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import { DETOUR, LINE, nth, PAUSED_LINE, places, point, STEP } from './route-edit.fixtures.ts';
import { shapeOf } from './route-shape.ts';
import {
	applyingStep,
	applyingSteps,
	endsMeet,
	maximumPoints,
	routePath,
	type RouteStep
} from './route-steps.ts';
import { distancesAlong, recordedSeconds } from './route-trim.ts';

const AROUND = { from: STEP * 3, to: STEP * 6 };

/** Five points walked, a ride inside a pause to forty steps east, and three walked on (RouteStepsTests+Clock.swift:116-119). */
const RIDE_LINE = [
	...Array.from({ length: 5 }, (_, index) => point(index, { at: index * 60 })),
	point(40, { at: 2040, resumed: true }),
	...[41, 42, 43].map((step) => point(step, { at: 2040 + (step - 40) * 60 }))
];

describe('a step and the time walked', () => {
	it('keeps the time a stretch drawn over a pause stood paused, as a pause where the stretch begins', () => {
		expect(recordedSeconds(PAUSED_LINE)).toBe(540);

		const straightened = applyingStep({ kind: 'replace', stretch: AROUND, path: [] }, PAUSED_LINE);

		expect(recordedSeconds(straightened)).toBe(540);
		const pauses = straightened.flatMap((at, index) => (at.startsSegment === true ? [index] : []));
		expect(pauses).toEqual([4]);
		expect(places(straightened.slice(4, 5))).toEqual(places(PAUSED_LINE.slice(3, 4)));
		expect(straightened[4]?.seconds).toBe((PAUSED_LINE[3]?.seconds ?? 0) + 660);
		// The pause stood still on the line; the straight way across is ground.
		expect(routeLengthMeters(straightened)).toBeCloseTo(STEP * 10, 2);

		const around = applyingStep(
			{ kind: 'replace', stretch: AROUND, path: routePath(DETOUR) },
			PAUSED_LINE
		);
		expect(recordedSeconds(around)).toBe(540);
		const unpaused = applyingStep({ kind: 'replace', stretch: AROUND, path: [] }, LINE);
		expect(unpaused.some((at) => at.startsSegment === true)).toBe(false);
	});

	it('does not double back a line that already ends where it began, across a pause that moved it or not', () => {
		// Out along the equator, and carried back home inside a pause.
		const carried = [...LINE, point(0.2, { at: 3600, resumed: true })];
		expect(shapeOf(carried)).toBeNull();
		expect(endsMeet(carried)).toBe(true);

		expect(applyingStep({ kind: 'outAndBack' }, carried)).toBe(carried);
		const twice = applyingSteps([{ kind: 'outAndBack' }, { kind: 'outAndBack' }], LINE);
		expect(twice.route).toHaveLength(LINE.length * 2 - 1);
		expect(twice.lastStepChangedLine).toBe(false);
		expect(applyingSteps([{ kind: 'outAndBack' }], LINE).lastStepChangedLine).toBe(true);
	});

	it('never leaves a line more than twice its points and the paths the steps carry', () => {
		// Doubled twice, past twice its points and the paths, and short of three times them.
		const count = 5000;
		const long = Array.from({ length: count }, (_, index) => point(index / 100));
		const length = routeLengthMeters(long);
		// Doubled back, then cut short of home, so it may be doubled again.
		const steps: RouteStep[] = [
			{ kind: 'outAndBack' },
			{ kind: 'trim', stretch: { from: 0, to: length * 2 - 500 }, endPauses: 0 },
			{ kind: 'outAndBack' }
		];

		const applied = applyingSteps(steps, long);

		expect(applyingSteps(steps.slice(0, 2), long).route).toEqual(applied.route);
		expect(applied.lastStepChangedLine).toBe(false);
		expect(applied.route.length).toBeLessThanOrEqual(maximumPoints(count));
	});

	it('keeps a pause at the edge of a stretch on its side, so the ride is never drawn as walked ground', () => {
		const walked = routeLengthMeters(RIDE_LINE);
		expect(walked).toBeCloseTo(STEP * 7, 2);

		const fromTheRide = applyingStep(
			{ kind: 'replace', stretch: { from: STEP * 4, to: STEP * 6 }, path: [] },
			RIDE_LINE
		);
		const toTheRide = applyingStep(
			{ kind: 'replace', stretch: { from: STEP * 2, to: STEP * 4 }, path: [] },
			RIDE_LINE
		);

		expect(routeLengthMeters(fromTheRide)).toBeCloseTo(walked, 2);
		expect(routeLengthMeters(toTheRide)).toBeCloseTo(walked, 2);
		expect(fromTheRide.filter((at) => at.startsSegment === true)).toHaveLength(1);
		expect(toTheRide.filter((at) => at.startsSegment === true)).toHaveLength(1);

		// Driven to the trailhead inside a pause, then walked: a stretch from the start begins where the walk did.
		const driven = [
			point(0, { at: 0 }),
			point(30, { at: 1800, resumed: true }),
			...[31, 32, 33].map((step) => point(step, { at: 1800 + (step - 30) * 60 }))
		];
		const redrawn = applyingStep(
			{ kind: 'replace', stretch: { from: 0, to: STEP }, path: [] },
			driven
		);
		expect(routeLengthMeters(redrawn)).toBeCloseTo(STEP * 3, 2);
		expect(redrawn.slice(0, 2)).toEqual(driven.slice(0, 2));
	});

	it('takes off its share of the crossing for a cut or a stretch taken out inside a way drawn with no times', () => {
		const detoured = applyingStep(
			{ kind: 'replace', stretch: AROUND, path: routePath(DETOUR) },
			LINE
		);
		expect(recordedSeconds(detoured)).toBe(600);
		const distances = distancesAlong(detoured);
		// From the fourth point, over the two of the way round, back to the seventh: three minutes.
		const [d3, d4, d6] = [distances[3] ?? 0, distances[4] ?? 0, distances[6] ?? 0];
		const crossing = d6 - d3;
		const inside = d4 + 20;

		const taken = applyingStep(
			{ kind: 'pause', stretch: { from: inside, to: inside + 20 } },
			detoured
		);
		const cut = applyingStep(
			{ kind: 'trim', stretch: { from: 0, to: inside }, endPauses: 0 },
			detoured
		);

		expect(recordedSeconds(taken)).toBeCloseTo(600 - (180 * 20) / crossing, 2);
		expect(recordedSeconds(cut)).toBeCloseTo(180 + (180 * (inside - d3)) / crossing, 2);
		expect(nth(cut, -1).inferred).toBe(true);
	});

	it('keeps a pause on the way out a pause on the way back', () => {
		const route = applyingStep({ kind: 'outAndBack' }, PAUSED_LINE);

		expect(route.filter((at) => at.startsSegment === true)).toHaveLength(2);
		expect(route.filter((at) => at.inferred === true)).toHaveLength(PAUSED_LINE.length - 2);
	});

	it('keeps every pause standing at the end of a stretch on the far side of it', () => {
		// Walked four steps, two one-point segments far off, and walked on: a GPX file of lone fixes.
		const lone = [
			...[0, 1, 2, 3, 4].map((step) => point(step)),
			point(10, { resumed: true }),
			point(20, { resumed: true }),
			...[21, 22, 23].map((step) => point(step))
		];

		const straightened = applyingStep(
			{ kind: 'replace', stretch: { from: STEP * 2, to: STEP * 4 }, path: [] },
			lone
		);

		expect(routeLengthMeters(straightened)).toBeCloseTo(routeLengthMeters(lone), 2);
		expect(straightened.filter((at) => at.startsSegment === true)).toHaveLength(2);
	});
});
