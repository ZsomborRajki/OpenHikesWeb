//
// How steep each stretch of a route is: the iOS app's RouteSteepnessTests,
// case for case, and what the web adds — a lone point, a line that never
// moves, and a recording as long as a document can carry.
//
// Routes are built along a meridian with heights set from the distance
// actually walked, so a stretch built at 12% measures at 12%. Their points
// are an exact binary fraction of a degree apart, so every leg is the same
// length to the last bit, and two stretches built alike tie as the app's
// tie-breaks mean them to rather than by rounding.
//

import { describe, expect, it } from 'vitest';
import { distanceMeters } from '#lib/general/geodesy.ts';
import { ROUTE_SHADES, type RouteShade } from '#lib/map/route-shade.ts';
import type { RoutePoint } from './route.ts';
import { routeLengthMeters } from './route-statistics.ts';
import {
	gradeReader,
	lowerBoundPercent,
	shadeForGrade,
	smoothedHeights,
	steepnessRuns
} from './route-steepness.ts';

/** Meters between points: twenty points to a window. */
const SPACING = 10;
/**
 * A little over `SPACING` in degrees (10.18 m), so twenty steps always fill a
 * window and nineteen never do. The app's tests step 10.01 m, which no binary
 * fraction is.
 */
const LATITUDE_STEP = 3 / 2 ** 15;

/**
 * A route walked north in legs of `meters` at `percent`, one point every
 * `SPACING` meters, starting at 500 m.
 */
function route(legs: readonly (readonly [meters: number, percent: number])[]): RoutePoint[] {
	const points: RoutePoint[] = [{ latitude: 47, longitude: 12, elevation: 500 }];
	for (const [meters, percent] of legs) {
		for (let step = 0; step < Math.round(meters / SPACING); step++) {
			const last = points.at(-1);
			if (last?.elevation === undefined) continue;
			const next = { latitude: last.latitude + LATITUDE_STEP, longitude: last.longitude };
			const walked = distanceMeters(last, next);
			points.push({ ...next, elevation: last.elevation + (walked * percent) / 100 });
		}
	}
	return points;
}

/** `point` with no height. */
function withoutHeight({ latitude, longitude }: RoutePoint): RoutePoint {
	return { latitude, longitude };
}

/** `points` walked again a little to the east, after a pause. */
function afterPause(points: readonly RoutePoint[]): RoutePoint[] {
	return points.map((point, index) => ({
		...point,
		longitude: point.longitude + 0.02,
		...(index === 0 ? { startsSegment: true } : {})
	}));
}

function shades(points: readonly RoutePoint[]): RouteShade[] {
	return steepnessRuns(points).map((run) => run.shade);
}

describe('route steepness', () => {
	it('reads signed grades across the same windows without crossing pauses or missing heights', () => {
		const up = route([[300, 12]]);
		const down = afterPause(route([[400, -8]]));
		const grade = gradeReader([...up, ...down]);
		expect(grade(0)).toBeCloseTo(0.12);
		expect(grade(routeLengthMeters(up))).toBeCloseTo(0.12);
		expect(grade(310)).toBeCloseTo(-0.08);
		expect(gradeReader([...up, { latitude: 48, longitude: 12 }, ...down])(350)).toBeNull();
		expect(gradeReader([])(0)).toBeNull();
	});
	it.each([
		[0, 'easiest'],
		[9.9, 'easiest'],
		[10, 'easy'],
		[14.9, 'easy'],
		[15, 'moderate'],
		[20, 'hard'],
		[29.9, 'hard'],
		[30, 'harder'],
		[39.9, 'harder'],
		[40, 'hardest'],
		[80, 'hardest'],
		[-17, 'moderate'],
		[-45, 'hardest']
	] as const)('puts a grade of %d%% on the %s step, up or down', (grade, shade) => {
		expect(shadeForGrade(grade)).toBe(shade);
	});

	it('starts every step but the first at its threshold', () => {
		expect(ROUTE_SHADES.map(lowerBoundPercent)).toEqual([0, 10, 15, 20, 30, 40]);
	});

	it('draws a level route as one easy stretch from end to end', () => {
		const points = route([[400, 0]]);

		const runs = steepnessRuns(points);

		expect(runs.map((run) => run.shade)).toEqual(['easiest']);
		expect(runs[0]?.coordinates).toHaveLength(points.length);
	});

	it('starts a second stretch where a climb starts, sharing the point between them', () => {
		const points = route([
			[400, 0],
			[400, 35]
		]);

		const runs = steepnessRuns(points);

		expect(runs.map((run) => run.shade)).toEqual(['easiest', 'harder']);
		expect(runs[0]?.coordinates.at(-1)).toBe(runs[1]?.coordinates.at(0));
		expect(runs.reduce((count, run) => count + run.coordinates.length, 0)).toBe(points.length + 1);
	});

	it('says how far along the route each stretch runs, from the start to the route’s length', () => {
		const points = route([
			[400, 0],
			[400, 35]
		]);

		const [first, last] = steepnessRuns(points);

		expect(first?.startMeters).toBe(0);
		expect(first?.endMeters).toBe(last?.startMeters);
		expect(first?.endMeters).toBeCloseTo(400, -1.5);
		expect(last?.endMeters).toBeCloseTo(routeLengthMeters(points), 3);
	});

	it('counts a descent as steep as the same climb', () => {
		expect(shades(route([[400, -45]]))).toEqual(['hardest']);
	});

	it('has nothing to color on a route with no heights', () => {
		expect(steepnessRuns(route([[300, 10]]).map(withoutHeight))).toEqual([]);
	});

	it('splits the stretch at a point with no height rather than measuring across it', () => {
		const points = route([[400, 0]]);
		const gap = points[20];
		if (gap === undefined) throw new Error('The route is shorter than it was built.');
		points[20] = withoutHeight(gap);

		const runs = steepnessRuns(points);

		expect(runs.map((run) => run.shade)).toEqual(['easiest', 'easiest']);
		expect(runs.flatMap((run) => run.coordinates)).not.toContain(points[20]);
	});

	it('measures no climb in a height carried across a pause', () => {
		const points: RoutePoint[] = [
			{ latitude: 47.0, longitude: 12, elevation: 0 },
			{ latitude: 47.001, longitude: 12, elevation: 0 },
			{ latitude: 47.011, longitude: 12, elevation: 1000, startsSegment: true },
			{ latitude: 47.012, longitude: 12, elevation: 1000 }
		];

		const runs = steepnessRuns(points);

		expect(runs.map((run) => run.shade)).toEqual(['easiest', 'easiest']);
		expect(runs.map((run) => run.coordinates.length)).toEqual([2, 2]);
	});

	it('splits the stretch at a pause even when the ground either side of it matches', () => {
		const walk = route([[400, 0]]);
		const resumed = afterPause(walk);

		const runs = steepnessRuns([...walk, ...resumed]);

		expect(runs.map((run) => run.shade)).toEqual(['easiest', 'easiest']);
		expect(runs.map((run) => run.coordinates.length)).toEqual([walk.length, resumed.length]);
	});

	it('gives a paused leg no length, so the stretch after it starts where the one before ends', () => {
		const walk = route([[400, 0]]);
		const resumed = afterPause(walk);

		const [before, after] = steepnessRuns([...walk, ...resumed]);

		expect(after?.startMeters).toBe(before?.endMeters);
	});

	it('never averages heights across a pause', () => {
		const points = route([[400, 0]]).map((point, index) =>
			index < 21
				? point
				: {
						...point,
						elevation: (point.elevation ?? 0) + 100,
						...(index === 21 ? { startsSegment: true } : {})
					}
		);

		const smoothed = smoothedHeights(points);

		points.forEach((point, index) => {
			expect(smoothed[index]).toBeCloseTo(point.elevation ?? Number.NaN, 2);
		});
	});

	it('averages each height over the 50 m of route either side of it', () => {
		// A knee from level ground into a 20% climb, at the 40th point: half the
		// 100 m averaged over is level and half climbs 10 m, so the height there
		// is 2.5 m over the knee's. A different reach is a different number.
		const points = route([
			[400, 0],
			[400, 20]
		]);

		expect(smoothedHeights(points)[40]).toBeCloseTo(502.5, 6);
	});

	it('joins a short climb just after a pause to the stretch after it, never across the pause', () => {
		const walk = route([[400, 0]]);
		const resumed = afterPause(
			route([
				[100, 40],
				[600, 0]
			])
		);

		const runs = steepnessRuns([...walk, ...resumed]);

		expect(runs.map((run) => run.shade)).toEqual(['easiest', 'easiest']);
		expect(runs.map((run) => run.coordinates.length)).toEqual([walk.length, resumed.length]);
	});

	it('folds a short last window into the stretch before it', () => {
		const points = route([
			[400, 0],
			[60, 40]
		]);

		const runs = steepnessRuns(points);

		expect(runs.map((run) => run.shade)).toEqual(['easiest']);
		expect(runs[0]?.coordinates).toHaveLength(points.length);
	});

	it('measures a stretch shorter than a window on its own', () => {
		expect(shades(route([[150, 45]]))).toEqual(['hardest']);
	});

	it('does not color the ground around one height that is meters out', () => {
		const points = route([[600, 0]]);
		const spike = points[20];
		if (spike?.elevation === undefined) throw new Error('The route is shorter than it was built.');
		points[20] = { ...spike, elevation: spike.elevation + 25 };

		expect(shades(points)).toEqual(['easiest']);
	});

	it('gives a stretch shorter than the minimum the color around it', () => {
		const points = route([
			[400, 0],
			[200, 50],
			[600, 0]
		]);

		const runs = steepnessRuns(points);

		expect(runs.map((run) => run.shade)).toEqual(['easiest']);
		expect(runs[0]?.coordinates).toHaveLength(points.length);
	});

	it('gives a climb just short of 300 m the color of the ground before it', () => {
		// One window at 35% and a short last one folded into it: 285 m.
		const points = route([
			[1000, 0],
			[280, 35]
		]);

		expect(shades(points)).toEqual(['easiest']);
	});

	it('joins a short stretch to the longer neighbor and then to the other of its color', () => {
		const points = route([
			[600, 0],
			[200, 50],
			[400, 0]
		]);

		const runs = steepnessRuns(points);

		expect(runs.map((run) => run.shade)).toEqual(['easiest']);
		expect(runs[0]?.coordinates).toHaveLength(points.length);
	});

	it('gives a short stretch as far from both neighbors the color of the longer one', () => {
		const points = route([
			[400, 0],
			[200, 17],
			[600, 35]
		]);

		const runs = steepnessRuns(points);

		expect(runs.map((run) => run.shade)).toEqual(['easiest', 'harder']);
		expect(runs.reduce((count, run) => count + run.coordinates.length, 0)).toBe(points.length + 1);
	});

	it('gives a short stretch as far from two neighbors as long as each other the color of the one before', () => {
		const points = route([
			[400, 0],
			[200, 17],
			[400, 35]
		]);

		const runs = steepnessRuns(points);

		expect(runs.map((run) => run.shade)).toEqual(['easiest', 'harder']);
		expect(runs.map((run) => run.coordinates.length)).toEqual([61, 41]);
	});

	it('keeps the steepness of a climb split across a threshold', () => {
		const points = route([
			[1000, 0],
			[200, 25],
			[200, 35],
			[1000, 0]
		]);

		expect(shades(points)).toEqual(['easiest', 'harder', 'easiest']);
	});

	it('leaves the heights of a steady climb where they are, however its points bunch up', () => {
		const sparse = route([[400, 12]]);
		const points: RoutePoint[] = [];
		sparse.slice(1).forEach((to, index) => {
			const from = sparse[index] ?? to;
			const parts = index >= 20 && index < 25 ? 10 : 1;
			for (let part = 0; part < parts; part++) {
				const fraction = part / parts;
				const [low, high] = [from.elevation ?? 0, to.elevation ?? 0];
				points.push({
					latitude: from.latitude + (to.latitude - from.latitude) * fraction,
					longitude: from.longitude,
					elevation: low + (high - low) * fraction
				});
			}
		});
		points.push(sparse.at(-1) ?? { latitude: 0, longitude: 0 });

		const smoothed = smoothedHeights(points);

		points.forEach((point, index) => {
			expect(smoothed[index]).toBeCloseTo(point.elevation ?? Number.NaN, 2);
		});
	});

	it('gives a piece of one point between two pauses no color', () => {
		const walk = route([[400, 0]]);
		const lone = { latitude: 47.1, longitude: 12, elevation: 900, startsSegment: true };
		const resumed = afterPause(route([[400, 0]]));

		const runs = steepnessRuns([...walk, lone, ...resumed]);

		expect(runs.map((run) => run.coordinates.length)).toEqual([walk.length, resumed.length]);
		expect(runs.flatMap((run) => run.coordinates)).not.toContain(lone);
	});

	it('gives a line that never moves no slope, and no color', () => {
		const still = { latitude: 47, longitude: 12, elevation: 500 };

		expect(steepnessRuns([still, still, still])).toEqual([]);
	});

	it('measures a recording as long as a document carries in well under a second', () => {
		// 150,000 points three meters apart, climbing and falling every few hundred meters.
		const points: RoutePoint[] = Array.from({ length: 150_000 }, (_, index) => ({
			latitude: 47 + (index * 3) / 111_195,
			longitude: 12,
			elevation: 500 + 40 * Math.sin(index / 60) + 25 * Math.sin(index / 23)
		}));

		const started = performance.now();
		const runs = steepnessRuns(points);
		const elapsed = performance.now() - started;

		expect(runs.length).toBeGreaterThan(100);
		expect(runs.every((run) => run.endMeters - run.startMeters >= 300)).toBe(true);
		expect(elapsed).toBeLessThan(1000);
	});
});
