import { describe, expect, it } from 'vitest';
import { plainPoint, type EditPoint } from './edit-point.ts';
import {
	endSpot,
	measuredLine,
	metersAt,
	nearestMeters,
	startSpot,
	timeAtCut
} from './measured-line.ts';

/** Points north along a meridian, a thousandth of a degree apart (RouteTrimLineTests.swift:20-26). */
const LATITUDE = 47.63;
const LONGITUDE = 12.86;
const SPACING = 0.001;

function north(
	step: number,
	seconds?: number,
	options: { resumed?: boolean; east?: number } = {}
): EditPoint {
	return plainPoint(
		{ latitude: LATITUDE + step * SPACING, longitude: LONGITUDE + (options.east ?? 0) },
		seconds,
		{ startsSegment: options.resumed === true, inferred: false }
	);
}

/** Four steps north, a minute each. */
const STRAIGHT = [0, 1, 2, 3, 4].map((step) => north(step, step * 60));
/** Two steps, a pause an hour long that moved the hiker six steps on, two more. */
const PAUSED = [
	north(0, 0),
	north(1, 60),
	north(2, 120),
	north(8, 3720, { resumed: true }),
	north(9, 3780),
	north(10, 3840)
];
/** Five steps north and the same five back, beside the way out (RouteTrimSessionTests.swift:44-46). */
const OUT_AND_BACK = [
	...[0, 1, 2, 3, 4, 5].map((step) => north(step, step * 60)),
	...[4, 3, 2, 1, 0].map((step) => north(step, (10 - step) * 60, { east: 0.00002 }))
];

describe('the measured line', () => {
	it('stands a cut between two points between them, on the map and on the clock', () => {
		const line = measuredLine(STRAIGHT);
		const meters = line.totalMeters * 0.375;

		expect(endSpot(line, meters).latitude).toBeCloseTo(LATITUDE + 1.5 * SPACING, 7);
		expect(timeAtCut(line, 'end', meters)).toBeCloseTo(90, 6);
		expect(startSpot(line, meters)).toEqual(endSpot(line, meters));
	});

	it('stands a cut on either end on the line’s first or last point', () => {
		const line = measuredLine(STRAIGHT);

		expect(startSpot(line, 0)).toEqual({ latitude: LATITUDE, longitude: LONGITUDE });
		expect(endSpot(line, line.totalMeters).latitude).toBe(STRAIGHT[4]?.latitude);
		expect(timeAtCut(line, 'start', 0)).toBe(0);
		expect(timeAtCut(line, 'end', line.totalMeters)).toBe(240);
	});

	it('stands an end before a pause and a start after it', () => {
		const line = measuredLine(PAUSED);
		const atThePause = line.distances[2] ?? 0;
		expect(line.distances[3]).toBe(atThePause);

		expect(endSpot(line, atThePause).latitude).toBe(PAUSED[2]?.latitude);
		expect(startSpot(line, atThePause).latitude).toBe(PAUSED[3]?.latitude);
		expect(timeAtCut(line, 'end', atThePause)).toBe(120);
		expect(timeAtCut(line, 'start', atThePause)).toBe(3720);
	});

	it('takes the pause on an end off a cut standing there only when asked to', () => {
		const home = [...STRAIGHT, north(140, 3 * 3600, { resumed: true })];
		const line = measuredLine(home);

		expect(endSpot(line, line.totalMeters).latitude).toBe(home.at(-1)?.latitude);
		expect(endSpot(line, line.totalMeters, true).latitude).toBe(STRAIGHT.at(-1)?.latitude);
		expect(timeAtCut(line, 'end', line.totalMeters, true)).toBe(240);
	});

	it('slides a handle on the map to the spot on the line nearest the pointer', () => {
		const line = measuredLine(STRAIGHT);
		// Beside the line, level with its third point.
		const pointer = { latitude: LATITUDE + 2 * SPACING, longitude: LONGITUDE + 0.0004 };

		expect(nearestMeters(line, pointer, 0)).toBeCloseTo(line.distances[2] ?? 0, 0);
	});

	it('keeps a handle on its own leg of an out-and-back', () => {
		const line = measuredLine(OUT_AND_BACK);
		// On the way out, two steps up, which the way back passes a meter and a half beside.
		const pointer = { latitude: LATITUDE + 2 * SPACING, longitude: LONGITUDE };

		const meters = nearestMeters(line, pointer, line.totalMeters) ?? 0;

		expect(Math.abs(meters - line.totalMeters * 0.8)).toBeLessThan(2);
		expect(Math.abs((nearestMeters(line, pointer, 0) ?? 0) - line.totalMeters * 0.2)).toBeLessThan(
			2
		);
	});

	it('never slides a handle onto a paused leg', () => {
		const line = measuredLine(PAUSED);
		// Halfway across the ground the pause skipped.
		const pointer = { latitude: LATITUDE + 5 * SPACING, longitude: LONGITUDE };

		expect(nearestMeters(line, pointer, line.distances[2] ?? 0)).toBeCloseTo(
			line.distances[2] ?? 0,
			2
		);
	});

	it('takes hold of the line where the pointer is near it, on the first pass of two over one ground', () => {
		const line = measuredLine(OUT_AND_BACK);
		const onIt = { latitude: LATITUDE + 2 * SPACING, longitude: LONGITUDE + 0.00001 };
		const offIt = { latitude: LATITUDE + 2 * SPACING, longitude: LONGITUDE + 0.01 };

		expect(metersAt(line, onIt, 20)).toBeCloseTo(line.totalMeters * 0.2, 0);
		expect(metersAt(line, offIt, 20)).toBeNull();
		expect(
			metersAt(measuredLine(PAUSED), { latitude: LATITUDE + 5 * SPACING, longitude: LONGITUDE }, 20)
		).toBeNull();
	});

	it('says when it ends with a drive', () => {
		// A kilometer and a half on foot, then six at a car's pace.
		const walked = Array.from({ length: 15 }, (_, step) => north(step, step * 120));
		const driven = [1, 2, 3, 4, 5, 6].map((leg) => north(14 + leg * 9, 1680 + leg * 60));

		const line = measuredLine([...walked, ...driven]);

		expect(line.carriedEnds.leading).toBeNull();
		expect(line.carriedEnds.trailing?.stretch.from).toBeCloseTo(line.distances[14] ?? 0, 2);
		expect(line.carriedEnds.trailing?.stretch.to).toBe(line.totalMeters);
		expect(line.shape).toBe('pointToPoint');
	});

	it('lets a handle go anywhere along the line, and of two passes as near, onto the nearer along it', () => {
		// North 1.5 km, 200 m east, and back south.
		const hairpin = [
			[0, 0],
			[0, 1500],
			[200, 1500],
			[200, 0]
		].map(([east = 0, step = 0]) =>
			plainPoint(
				{
					latitude: LATITUDE + step / 111_195,
					longitude: LONGITUDE + east / (111_195 * Math.cos((LATITUDE * Math.PI) / 180))
				},
				undefined,
				{ startsSegment: false, inferred: false }
			)
		);
		const line = measuredLine(hairpin);
		const north = LATITUDE + 50 / 111_195;
		const metersEast = (east: number) => east / (111_195 * Math.cos((LATITUDE * Math.PI) / 180));
		// On the way up, 50 m from the start and 3.15 km back from the end handle.
		const onTheWayUp = { latitude: north, longitude: LONGITUDE };
		// Halfway between the way up and the way down.
		const between = { latitude: north, longitude: LONGITUDE + metersEast(100) };

		expect(nearestMeters(line, onTheWayUp, line.totalMeters)).toBeCloseTo(50, 0);
		expect(nearestMeters(line, between, line.totalMeters)).toBeCloseTo(line.totalMeters - 50, 0);
		expect(nearestMeters(line, between, 0)).toBeCloseTo(50, 0);
	});

	it('puts a handle let go on a leg apart from the others on that leg, however far along', () => {
		// North 1.1 km, 11 m east, and back south: two legs a path's width apart.
		const hairpin = [
			[0, 0],
			[0, 1100],
			[11, 1100],
			[11, 0]
		].map(([east = 0, meters = 0]) =>
			plainPoint(
				{
					latitude: LATITUDE + meters / 111_195,
					longitude: LONGITUDE + east / (111_195 * Math.cos((LATITUDE * Math.PI) / 180))
				},
				undefined,
				{ startsSegment: false, inferred: false }
			)
		);
		const line = measuredLine(hairpin);
		// On the way down, 2.12 km along the line and 11 m beside the way up.
		const onTheWayDown = endSpot(line, 2120);

		expect(nearestMeters(line, onTheWayDown, 0)).toBeCloseTo(2120, 0);
	});
});
