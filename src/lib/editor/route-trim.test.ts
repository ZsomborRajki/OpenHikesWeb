import { describe, expect, it } from 'vitest';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import type { EditPoint } from './edit-point.ts';
import { point, STEP } from './route-edit.fixtures.ts';
import {
	distancesAlong,
	endPauseOf,
	recordedSeconds,
	trimmed,
	type EndPauses
} from './route-trim.ts';

/** `route` cut to the stretch from `from` to `to` meters along it. */
function cut(
	route: readonly EditPoint[],
	from: number,
	to: number,
	pauses?: EndPauses
): EditPoint[] {
	return trimmed(route, distancesAlong(route), { from, to }, pauses);
}

/** Five points a step apart, a minute and ten meters of climb between each (RouteTrimTests.swift:47-49). */
const LINE = Array.from({ length: 5 }, (_, index) =>
	point(index, { at: index * 60, elevation: 500 + index * 10 })
);

/** Out two steps, a pause that moved the hiker to step ten, on two more (RouteTrimTests.swift:143-150). */
const PAUSED = [
	point(0, { at: 0 }),
	point(1, { at: 60 }),
	point(2, { at: 120 }),
	point(10, { at: 3600, resumed: true }),
	point(11, { at: 3660 }),
	point(12, { at: 3720 })
];

describe('a trim', () => {
	it('that takes nothing off gives the line back as it was', () => {
		const route = [point(0, { resumed: true, inferred: true }), point(1), point(2)];

		expect(cut(route, 0, routeLengthMeters(route))).toEqual(route);
		expect(cut(route, -50, 1_000_000)).toEqual(route);
	});

	it('with a cut on a point keeps the points between the cuts untouched', () => {
		const kept = cut(LINE, STEP, 3 * STEP);

		expect(kept).toEqual(LINE.slice(1, 4));
		expect(routeLengthMeters(kept)).toBeCloseTo(2 * STEP, 2);
	});

	it('with a cut between two points makes one there, with that spot’s height and time', () => {
		const kept = cut(LINE, 0.5 * STEP, 3.25 * STEP);

		expect(kept).toHaveLength(5);
		expect(kept.slice(1, 4)).toEqual(LINE.slice(1, 4));
		const [first, last] = [kept[0], kept.at(-1)];
		expect(first?.longitude).toBeCloseTo(0.0005, 9);
		expect(first?.elevation).toBeCloseTo(505, 3);
		expect(first?.seconds).toBeCloseTo(30, 6);
		expect(last?.longitude).toBeCloseTo(0.00325, 9);
		expect(last?.elevation).toBeCloseTo(532.5, 3);
		expect(last?.seconds).toBeCloseTo(195, 6);
		expect(routeLengthMeters(kept)).toBeCloseTo(2.75 * STEP, 2);
	});

	it('with a cut within half a meter of a point takes the point', () => {
		expect(cut(LINE, STEP + 0.3, 3 * STEP - 0.3)).toEqual(LINE.slice(1, 4));
		expect(cut(LINE, STEP + 0.45, 3 * STEP - 0.45)).toEqual(LINE.slice(1, 4));
		const past = cut(LINE, STEP + 0.6, 3 * STEP);
		expect(past).toHaveLength(3);
		expect(past[0]?.longitude).toBeGreaterThan(LINE[1]?.longitude ?? 0);
	});

	it('makes a point with no height where an end of its leg has none, at the time of the stamps either side', () => {
		const route = [
			point(0, { at: 0, elevation: 500 }),
			point(2),
			point(4, { at: 240, elevation: 540 })
		];

		const kept = cut(route, STEP, 3 * STEP);

		expect(kept).toHaveLength(3);
		expect([kept[0]?.elevation, kept[2]?.elevation]).toEqual([undefined, undefined]);
		// A way drawn with no times was crossed at one pace: a quarter of the way is a quarter of the time.
		expect(kept[0]?.seconds).toBeCloseTo(60, 6);
		expect(kept[2]?.seconds).toBeCloseTo(180, 6);

		const withAPause = [
			point(0, { at: 0 }),
			point(2),
			point(3, { resumed: true }),
			point(4, { at: 240 })
		];
		expect(cut(withAPause, STEP, 4 * STEP)[0]?.seconds).toBeUndefined();
	});

	it('gives a point it takes with no time the time of the stamps either side', () => {
		const route = [point(0, { at: 0 }), point(2), point(4, { at: 240 })];

		expect(cut(route, 2 * STEP, 4 * STEP)[0]?.seconds).toBeCloseTo(120, 6);
		expect(cut(route, 0, 2 * STEP).at(-1)?.seconds).toBeCloseTo(120, 6);
		const untimedEnds = [point(0), point(2, { at: 120 }), point(4)];
		expect(cut(untimedEnds, 0, 4 * STEP)).toEqual(untimedEnds);
	});

	it('makes an end that is a guess where the leg it stands on was one', () => {
		const route = [point(0), point(2), point(4, { inferred: true })];

		expect(cut(route, 0, 3 * STEP).at(-1)?.inferred).toBe(true);
	});

	it('begins on a point that names no pause and no guess', () => {
		const route = [point(0), point(2, { inferred: true }), point(4), point(6)];

		const onAPoint = cut(route, 2 * STEP, 6 * STEP);
		const betweenPoints = cut(route, STEP, 6 * STEP);

		expect(onAPoint[0]?.inferred).toBeUndefined();
		expect(betweenPoints[0]?.inferred).toBeUndefined();
		expect(betweenPoints[1]?.inferred).toBe(true);
	});

	it('at a pause ends on the fix before it', () => {
		expect(cut(PAUSED, 0, 2 * STEP)).toEqual(PAUSED.slice(0, 3));
	});

	it('at a pause begins on the fix after it, and not as a pause', () => {
		const kept = cut(PAUSED, 2 * STEP, 4 * STEP);

		expect(kept).toHaveLength(3);
		expect(kept[0]?.longitude).toBe(PAUSED[3]?.longitude);
		expect(kept[0]?.startsSegment).toBeUndefined();
		expect(kept.slice(1)).toEqual(PAUSED.slice(4));
	});

	it('takes off a pause the line ends on only when it says so', () => {
		const route = [...LINE.slice(0, 3), point(140, { at: 7200, resumed: true })];
		const total = 2 * STEP;

		expect(cut(route, 0, total)).toEqual(route);
		expect(cut(route, 0, total, endPauseOf('end'))).toEqual(route.slice(0, 3));
	});

	it('takes off a pause the line opens with only when it says so', () => {
		const resumed = { ...LINE[0], startsSegment: true } as EditPoint;
		const route = [point(-140), resumed, ...LINE.slice(1, 3)];
		const total = 2 * STEP;

		expect(cut(route, 0, total)).toEqual(route);
		expect(cut(route, 0, total, endPauseOf('start'))).toEqual(LINE.slice(0, 3));
	});

	it('keeps a pause between the cuts', () => {
		const kept = cut(PAUSED, STEP, 3 * STEP);

		expect(kept).toEqual(PAUSED.slice(1, 5));
		expect(routeLengthMeters(kept)).toBeCloseTo(2 * STEP, 2);
	});

	it('that leaves no line gives nothing', () => {
		expect(cut(LINE, STEP, STEP)).toEqual([]);
		expect(cut(LINE, STEP + 0.1, STEP + 0.2)).toEqual([]);
		expect(cut([point(0)], 0, 10)).toEqual([]);
		expect(cut([], 0, 10)).toEqual([]);
		expect(trimmed(LINE, [0], { from: 0, to: 10 })).toEqual([]);
	});

	it('counts the recorded time as the gaps between stamped points, less a pause’s', () => {
		expect(recordedSeconds(PAUSED)).toBe(240);
		expect(recordedSeconds(LINE)).toBe(240);
		expect(recordedSeconds([point(0), point(1)])).toBe(0);
		expect(recordedSeconds([point(0, { at: 0 }), point(1), point(2), point(3, { at: 180 })])).toBe(
			180
		);
		expect(
			recordedSeconds([
				point(0, { at: 0 }),
				point(1),
				point(2, { resumed: true }),
				point(3, { at: 180 })
			])
		).toBe(0);
		expect(recordedSeconds([point(0, { at: 180 }), point(1), point(2, { at: 0 })])).toBe(0);
	});

	it('measures distances on the axis a hike is measured on, a paused leg adding nothing', () => {
		const distances = distancesAlong(PAUSED);

		expect(distances[2]).toBe(distances[3]);
		expect(distances.at(-1)).toBe(routeLengthMeters(PAUSED));
	});
});
