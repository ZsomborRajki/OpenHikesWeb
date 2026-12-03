import { describe, expect, it } from 'vitest';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import { withLeg, type EditPoint } from './edit-point.ts';
import { DETOUR, LINE, LOOP, nth, places, point, STEP } from './route-edit.fixtures.ts';
import {
	applyingStep,
	applyingSteps,
	pathCoordinateCount,
	routePath,
	type RouteStep
} from './route-steps.ts';
import { distancesAlong, recordedSeconds, trimmed } from './route-trim.ts';

const TOTAL = STEP * 10;
const AROUND = { from: STEP * 3, to: STEP * 6 };
const BEYOND = { from: TOTAL + 10, to: TOTAL + 20 };

function guessed(at: EditPoint): EditPoint {
	return withLeg(at, { startsSegment: false, inferred: true });
}

function pauseIndexes(route: readonly EditPoint[]): number[] {
	return route.flatMap((at, index) => (at.startsSegment === true ? [index] : []));
}

function cut(route: readonly EditPoint[], from: number, to: number): EditPoint[] {
	return trimmed(route, distancesAlong(route), { from, to });
}

describe('a step', () => {
	it('drawing a stretch along another way is a guess, and leaves the ground either side as it was', () => {
		const route = applyingStep({ kind: 'replace', stretch: AROUND, path: routePath(DETOUR) }, LINE);

		expect(route).toHaveLength(4 + 2 + 5);
		expect(route.slice(0, 4)).toEqual(LINE.slice(0, 4));
		expect(route.slice(7)).toEqual(LINE.slice(7));
		expect(places(route.slice(4, 6))).toEqual([
			[0.001, 0.004],
			[0.001, 0.005]
		]);
		expect(route.slice(4, 6).every((at) => at.inferred === true && at.seconds === undefined)).toBe(
			true
		);
		// The leg back onto the line is the last of the guess.
		expect(route[6]).toEqual(guessed(nth(LINE, 6)));
		expect([route[3]?.inferred, route[7]?.inferred]).toEqual([undefined, undefined]);
		expect(recordedSeconds(route)).toBe(600);
	});

	it('straightening a stretch joins the two points either side of it', () => {
		const route = applyingStep({ kind: 'replace', stretch: AROUND, path: [] }, LINE);

		expect(route).toEqual([...LINE.slice(0, 4), guessed(nth(LINE, 6)), ...LINE.slice(7)]);
	});

	it('on a stretch that begins and ends between points makes a point at each end, with its time', () => {
		const route = applyingStep(
			{ kind: 'replace', stretch: { from: STEP * 2.5, to: STEP * 6.5 }, path: [] },
			LINE
		);

		expect(route).toHaveLength(3 + 1 + 1 + 4);
		const [left, rejoined] = [route[3], route[4]];
		expect(left?.longitude).toBeCloseTo(0.0025, 9);
		expect(left?.seconds).toBeCloseTo(150, 6);
		expect(rejoined?.longitude).toBeCloseTo(0.0065, 9);
		expect(rejoined?.seconds).toBeCloseTo(390, 6);
		expect(rejoined?.inferred).toBe(true);
	});

	it('drawing a path that names the line’s own points at its ends does not draw them twice', () => {
		const withEnds = routePath([nth(LINE, 3), ...DETOUR, nth(LINE, 6)]);

		const route = applyingStep({ kind: 'replace', stretch: AROUND, path: withEnds }, LINE);

		expect(route).toEqual(
			applyingStep({ kind: 'replace', stretch: AROUND, path: routePath(DETOUR) }, LINE)
		);
	});

	it('on a stretch that reaches both ends leaves the two ends and the path between', () => {
		const route = applyingStep(
			{ kind: 'replace', stretch: { from: 0, to: TOTAL }, path: routePath(DETOUR) },
			LINE
		);

		expect(route).toHaveLength(4);
		expect(route[0]).toEqual(LINE[0]);
		expect(route[3]).toEqual(guessed(nth(LINE, 10)));
	});

	it('taking a stretch out makes a pause: no distance, no trail, and no time', () => {
		const route = applyingStep({ kind: 'pause', stretch: AROUND }, LINE);

		expect(route).toHaveLength(4 + 5);
		expect(route[4]?.startsSegment).toBe(true);
		expect(route[4]?.longitude).toBe(LINE[6]?.longitude);
		expect(route[4]?.inferred).toBeUndefined();
		expect(routeLengthMeters(route)).toBeCloseTo(STEP * 7, 2);
		expect(recordedSeconds(route)).toBe(420);
	});

	it('taking a stretch out of an end is a cut', () => {
		const fromTheStart = applyingStep({ kind: 'pause', stretch: { from: 0, to: STEP * 3 } }, LINE);
		const offTheEnd = applyingStep({ kind: 'pause', stretch: { from: STEP * 6, to: TOTAL } }, LINE);

		expect(fromTheStart).toEqual(cut(LINE, STEP * 3, TOTAL));
		expect(offTheEnd).toEqual(cut(LINE, 0, STEP * 6));
		expect(pauseIndexes(fromTheStart)).toEqual([]);
	});

	it('turning a line round keeps its ground and loses its clock, and a pause stays on its leg', () => {
		const paused = LINE.map((at, index) => (index === 5 ? { ...at, startsSegment: true } : at));

		const route = applyingStep({ kind: 'reverse' }, paused);
		const back = applyingStep({ kind: 'reverse' }, route);

		expect(places(route)).toEqual(places(paused.toReversed()));
		expect(route.every((at) => at.seconds === undefined)).toBe(true);
		// The leg between the fifth and sixth points, arrived at from the other side.
		expect(pauseIndexes(route)).toEqual([6]);
		expect(routeLengthMeters(route)).toBeCloseTo(routeLengthMeters(paused), 2);
		expect(places(back)).toEqual(places(paused));
		expect(pauseIndexes(back)).toEqual([5]);
	});

	it('beginning a loop somewhere else gives the same ground from there, closed, with no clock', () => {
		const route = applyingStep({ kind: 'startAt', meters: STEP * 4 }, LOOP);

		expect(route).toHaveLength(LOOP.length);
		expect(places([nth(route, 0), nth(route, -1)])).toEqual([
			[0, 0.004],
			[0, 0.004]
		]);
		expect(routeLengthMeters(route)).toBeCloseTo(routeLengthMeters(LOOP), 2);
		expect(route.every((at) => at.seconds === undefined && at.inferred !== true)).toBe(true);
	});

	it('makes the gap a loop left between its ends a guess once it is in the middle of the line', () => {
		const open = [...LOOP.slice(0, -1), point(0, { north: 0.5 })];

		const route = applyingStep({ kind: 'startAt', meters: STEP * 4 }, open);

		expect(route).toHaveLength(open.length + 1);
		expect(places(route.filter((at) => at.inferred === true))).toEqual([[0, 0]]);
	});

	it('closes a line along a path, or straight, and leaves a closed one alone', () => {
		const straight = applyingStep({ kind: 'closeLoop', path: [] }, LINE);
		const round = applyingStep({ kind: 'closeLoop', path: routePath(DETOUR) }, LINE);

		expect(straight).toHaveLength(LINE.length + 1);
		expect(straight.slice(0, -1)).toEqual(LINE);
		expect(places(straight.slice(-1))).toEqual(places(LINE.slice(0, 1)));
		expect(straight.at(-1)?.inferred).toBe(true);
		expect(straight.at(-1)?.seconds).toBeUndefined();
		expect(round).toHaveLength(LINE.length + 3);
		expect(round.slice(-3).every((at) => at.inferred === true)).toBe(true);
		expect(applyingStep({ kind: 'closeLoop', path: [] }, LOOP)).toBe(LOOP);
	});

	it('going out and back draws the line and the same way back, which nobody recorded', () => {
		const route = applyingStep({ kind: 'outAndBack' }, LINE);

		expect(route).toHaveLength(LINE.length * 2 - 1);
		expect(route.slice(0, LINE.length)).toEqual(LINE);
		expect(places(route.slice(-LINE.length))).toEqual(places(LINE.toReversed()));
		expect(
			route
				.slice(-(LINE.length - 1))
				.every((at) => at.inferred === true && at.seconds === undefined)
		).toBe(true);
		expect(routeLengthMeters(route)).toBeCloseTo(TOTAL * 2, 2);
		expect(recordedSeconds(route)).toBe(600);
	});

	it('applies in the order the steps were made, each to the line the one before left', () => {
		const trim: RouteStep = { kind: 'trim', stretch: { from: 0, to: STEP * 6 }, endPauses: 0 };

		const cutThenTurned = applyingSteps([trim, { kind: 'reverse' }], LINE);
		const turnedThenCut = applyingSteps([{ kind: 'reverse' }, trim], LINE);

		expect(places(cutThenTurned.route)).toEqual(places(LINE.slice(0, 7).toReversed()));
		expect(places(turnedThenCut.route)).toEqual(places(LINE.slice(4).toReversed()));
		expect(applyingSteps([], LINE).route).toBe(LINE);
	});

	it('that does not fit the line leaves the line as it was', () => {
		expect(applyingStep({ kind: 'replace', stretch: BEYOND, path: routePath(DETOUR) }, LINE)).toBe(
			LINE
		);
		expect(applyingStep({ kind: 'pause', stretch: BEYOND }, LINE)).toBe(LINE);
		expect(applyingStep({ kind: 'pause', stretch: { from: 0, to: TOTAL } }, LINE)).toBe(LINE);
		expect(applyingStep({ kind: 'startAt', meters: 0 }, LOOP)).toBe(LOOP);
		expect(applyingStep({ kind: 'startAt', meters: routeLengthMeters(LOOP) }, LOOP)).toBe(LOOP);
		expect(applyingStep({ kind: 'trim', stretch: BEYOND, endPauses: 0 }, LINE)).toBe(LINE);
		expect(applyingStep({ kind: 'reverse' }, LINE.slice(0, 1))).toEqual(LINE.slice(0, 1));
		expect(applyingSteps([{ kind: 'pause', stretch: BEYOND }], LINE)).toEqual({
			route: LINE,
			lastStepChangedLine: false
		});
	});

	it('keeps a path to a millionth of a degree, and counts its points', () => {
		const fine = routePath([{ latitude: 47.123456789, longitude: 12.987654321 }]);

		expect(fine).toEqual([{ latitude: 47.123457, longitude: 12.987654 }]);
		expect(
			pathCoordinateCount([
				{ kind: 'replace', stretch: AROUND, path: routePath(DETOUR) },
				{ kind: 'closeLoop', path: fine },
				{ kind: 'reverse' }
			])
		).toBe(3);
	});
});
