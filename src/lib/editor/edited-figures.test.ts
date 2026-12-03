import { describe, expect, it } from 'vitest';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import { walkingTimeSeconds } from '#lib/hikes/walking-time.ts';
import { movingCut, openedSession } from './edit-session.ts';
import {
	cutFigures,
	durationSeconds,
	editedFigures,
	movingSeconds,
	type CutFigures,
	type DistanceBasis,
	type HikeFigures
} from './edited-figures.ts';
import { LINE, point, some, STEP } from './route-edit.fixtures.ts';

/** The point `meters` east along the equator, at `at` seconds. */
function along(meters: number, at: number) {
	return point(meters / STEP, { at });
}

describe('the figures of an edited line', () => {
	it('take off the hike’s own distance what the edit took off the line', () => {
		const length = routeLengthMeters(LINE);

		const trimmed = editedFigures(LINE.slice(0, 6), {
			hikeDistanceMeters: length - 40,
			lineLengthMeters: length
		});
		const unedited = editedFigures(LINE, {
			hikeDistanceMeters: length - 40,
			lineLengthMeters: length
		});

		expect(trimmed.distanceMeters).toBe(Math.round(STEP * 5 - 40));
		expect(unedited.distanceMeters).toBe(Math.round(length - 40));
		expect(
			editedFigures(LINE.slice(0, 2), { hikeDistanceMeters: 0, lineLengthMeters: length })
				.distanceMeters
		).toBe(0);
	});

	it('count the climb in runs, a pause ending one, and round heights as the app does', () => {
		const heights = [500, 540, 900, 880, 905];
		const route = heights.map((elevation, index) =>
			point(index, { elevation, resumed: index === 2 })
		);

		const figures = editedFigures(route, { hikeDistanceMeters: 0, lineLengthMeters: 0 });

		expect([figures.ascentMeters, figures.descentMeters]).toEqual([65, 20]);
		expect([figures.highestMeters, figures.lowestMeters]).toEqual([905, 500]);
		const low = editedFigures([point(0, { elevation: -2.5 }), point(1, { elevation: 10 })], {
			hikeDistanceMeters: 0,
			lineLengthMeters: 0
		});
		expect(low.lowestMeters).toBe(-3);
		const flat = editedFigures([point(0, { elevation: 500 }), point(1)], {
			hikeDistanceMeters: 0,
			lineLengthMeters: 0
		});
		expect([flat.ascentMeters, flat.descentMeters, flat.highestMeters]).toEqual([null, null, 500]);
	});

	it('give a walk its duration and moving time, and a line with no clock its walking time', () => {
		const length = routeLengthMeters(LINE);
		const walk = editedFigures(LINE, { hikeDistanceMeters: length, lineLengthMeters: length });
		const untimed = LINE.map((_, index) => point(index, { elevation: 500 + index * 30 }));
		const trail = editedFigures(untimed, { hikeDistanceMeters: length, lineLengthMeters: length });

		expect([walk.durationSeconds, walk.movingSeconds, walk.estimatedSeconds]).toEqual([
			600,
			600,
			null
		]);
		expect([trail.durationSeconds, trail.movingSeconds]).toEqual([null, null]);
		expect(trail.estimatedSeconds).toBe(Math.round(walkingTimeSeconds(length, 300, 0)));
		const heightless = editedFigures(
			LINE.map((_, index) => point(index)),
			{
				hikeDistanceMeters: length,
				lineLengthMeters: length
			}
		);
		expect(heightless.estimatedSeconds).toBeNull();
	});

	it('leave out of the moving time a stop the hiker stood through', () => {
		const standing = Array.from({ length: 13 }, (_, step) => along(0, step * 10));
		const walking = [1, 2, 3, 4, 5].map((leg) => along(leg * 100, 120 + leg * 60));

		const route = [...standing, ...walking];

		expect(durationSeconds(route)).toBe(420);
		expect(movingSeconds(route)).toBe(20 + 5 * 60);
	});

	it('pass over a time that runs backwards, and judge no pause', () => {
		const backwards = [along(0, 0), along(100, 100), along(200, 50), along(300, 200)];
		// Driven five kilometers while paused, which a stillness rule alone would call walking.
		const paused = [along(0, 0), along(100, 60), along(5000, 3600), along(5100, 3660)].map(
			(at, index) => (index === 2 ? { ...at, startsSegment: true } : at)
		);

		expect(movingSeconds(backwards)).toBe(200);
		expect(movingSeconds(paused)).toBe(120);
		expect(durationSeconds([point(0, { at: 5 }), point(1, { at: 5 })])).toBeNull();
	});

	it('keep a long walk’s moving time with a window a half minute long', () => {
		const route = Array.from({ length: 5000 }, (_, step) => along(step * 2, step));

		expect(movingSeconds(route)).toBe(4999);
	});

	it('neither measures nor measures from a time that does not move the clock on, and moves no longer than the walk lasted', () => {
		const route = [along(0, 0), along(100, 100), along(200, 50), along(300, 60)];

		expect(movingSeconds(route)).toBe(100);
		expect(
			editedFigures(route, { hikeDistanceMeters: 300, lineLengthMeters: 300 }).movingSeconds
		).toBe(60);
	});

	it('gives a walk with heights no walking time: it has a clock of its own', () => {
		const length = routeLengthMeters(LINE);
		const climbing = LINE.map((at, index) => ({ ...at, elevation: 500 + index * 30 }));

		const walk = editedFigures(climbing, { hikeDistanceMeters: length, lineLengthMeters: length });

		expect([walk.ascentMeters, walk.estimatedSeconds]).toEqual([300, null]);
	});

	it('show under the chart what the cuts keep, take off and last, as the handles move', () => {
		const length = routeLengthMeters(LINE);
		const basis: DistanceBasis = { hikeDistanceMeters: length - 40, lineLengthMeters: length };
		const session = movingCut(
			movingCut(some(openedSession(LINE)), 'start', STEP * 2),
			'end',
			STEP * 8
		);

		const strip: CutFigures = cutFigures(session, basis);
		const whole: HikeFigures = editedFigures(LINE, basis);

		expect(strip.isStretch).toBe(false);
		expect(strip.keptMeters).toBeCloseTo(STEP * 6, 2);
		expect(strip.removedMeters).toBeCloseTo(STEP * 4, 2);
		expect(strip.distanceMeters).toBeCloseTo(STEP * 6 - 40, 2);
		expect(strip.durationSeconds).toBeCloseTo(360, 3);
		expect(whole.durationSeconds).toBe(600);
		const untimed = some(openedSession(LINE.map((_, index) => point(index))));
		expect(cutFigures(untimed, basis).durationSeconds).toBeNull();
	});
});
