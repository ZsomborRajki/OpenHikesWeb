//
// The trail being drawn, colored stretch by stretch as a hike's line is
// (`hikes/route-shading.ts`), so the maker shows what the trail will look
// like once it is walked: the iOS app's `TrailDraftShading`.
//
// By difficulty, from the trail graph the legs were routed over, and only
// from what the router holds: nothing is fetched to color a drawing. By
// steepness, from the heights read along the line once it settles. A leg
// drawn straight because no path joins its ends, or a region could not be
// read, is left uncolored either way (TrailDraftShading.swift:17-23): its
// straight placeholder is not ground anyone will walk, and colors over it
// would hide the dashes that say so.
//

import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { shadedRuns, type RouteColoring } from '#lib/hikes/route-shading.ts';
import type { RoutePoint } from '#lib/hikes/route.ts';
import type { ShadedRun } from '#lib/hikes/shaded-run.ts';
import { analyzeTrail, type TrailAnalysis } from '#lib/routing/trail-breakdown.ts';
import type { TrailGraph } from '#lib/routing/trail-graph.ts';
import { canBeSaved, isRouting, type TrailDraft } from './trail-draft.ts';
import { isDegraded, type TrailLeg } from './trail-leg.ts';

/**
 * What the line shows of a coloring:
 * - `colored`: its colors.
 * - `finding`: none yet, and they are on their way: a leg is being routed,
 *   or the heights are being read.
 * - `noLine`: none, for want of two stops.
 * - `straight`: none, because no leg is one the coloring colors: by
 *   steepness, every leg is straight for want of a path; by difficulty, no
 *   leg follows a path, Follow Paths off included.
 * - `uncolored`: none, and none are coming: the heights could not be read,
 *   or the paths have no grade.
 */
export type TrailColoringState = 'colored' | 'finding' | 'noLine' | 'straight' | 'uncolored';

/**
 * The stretches the line of `legs`, `route`, is drawn in by `coloring`, in
 * route order: by difficulty, `trail`'s graded stretches; by steepness, the
 * line's own heights, a degraded leg left out.
 */
export function trailShades(
	route: readonly RoutePoint[],
	legs: readonly TrailLeg[],
	coloring: RouteColoring,
	trail: TrailAnalysis | null
): ShadedRun[] {
	if (coloring !== 'elevation') return shadedRuns(route, coloring, trail);
	return shadedRuns(withoutDegradedHeights(route, legs), coloring, null);
}

/**
 * What OpenStreetMap says of the line `route` of `legs`, over `graph`, a
 * degraded leg left out: it is walked as a pause, which nothing is measured
 * across, and the stretches after it are moved along by its length, so each
 * stays where it is on the line the chart draws.
 */
export function measuredTrail(
	route: readonly Coordinate[],
	legs: readonly TrailLeg[],
	graph: TrailGraph
): TrailAnalysis {
	const paused: RoutePoint[] = [...route];
	const gaps: { readonly at: number; readonly meters: number }[] = [];
	let skipped = 0;
	forEachLeg(route, legs, (leg, start, end, along) => {
		if (!isDegraded(leg.snap)) return;
		let meters = 0;
		for (let index = start + 1; index <= end; index++) {
			const [before, point] = [route[index - 1], route[index]];
			if (before === undefined || point === undefined) continue;
			paused[index] = { ...point, startsSegment: true };
			meters += distanceMeters(before, point);
		}
		gaps.push({ at: along - skipped, meters });
		skipped += meters;
	});
	const analysis = analyzeTrail(paused, graph);
	const moved = (walked: number, middle: number) =>
		walked + gaps.reduce((sum, gap) => (gap.at < middle ? sum + gap.meters : sum), 0);
	return {
		...analysis,
		difficultyRuns: analysis.difficultyRuns.map((run) => {
			const middle = (run.meters.start + run.meters.end) / 2;
			return {
				...run,
				meters: { start: moved(run.meters.start, middle), end: moved(run.meters.end, middle) }
			};
		})
	};
}

/**
 * Calls `visit` with each leg of `route` and the indexes of its first and
 * last points there, and how far along the route it starts. `legs` are the
 * ones `route` was flattened from, so each starts where the one before ends.
 */
function forEachLeg(
	route: readonly Coordinate[],
	legs: readonly TrailLeg[],
	visit: (leg: TrailLeg, start: number, end: number, along: number) => void
): void {
	let start = 0;
	let along = 0;
	for (const leg of legs) {
		const end = Math.min(start + leg.coordinates.length - 1, route.length - 1);
		visit(leg, start, end, along);
		along += leg.distanceMeters;
		start = end;
	}
}

/**
 * `route` with no height on any point of a degraded leg, its two ends
 * included: a leg of two points has nothing between them to clear, and a
 * window spanning it would be the grade of the placeholder. `legs` are the
 * ones `route` was flattened from, so each starts where the one before ends.
 */
export function withoutDegradedHeights(
	route: readonly RoutePoint[],
	legs: readonly TrailLeg[]
): RoutePoint[] {
	const cleared = [...route];
	forEachLeg(route, legs, (leg, start, end) => {
		if (!isDegraded(leg.snap)) return;
		for (let index = start; index <= end; index++) {
			const point = cleared[index];
			if (point !== undefined) cleared[index] = withoutHeight(point);
		}
	});
	return cleared;
}

/** Where the line stands with `coloring`, drawn in `runs`, while the heights are or are not on their way. */
export function trailColoringState(
	coloring: RouteColoring,
	runs: readonly ShadedRun[],
	draft: TrailDraft,
	awaitsHeights: boolean
): TrailColoringState {
	if (runs.length > 0) return 'colored';
	if (!canBeSaved(draft)) return 'noLine';
	if (coloring === 'off') return 'uncolored';
	if (coloring === 'elevation') {
		if (draft.legs.every((leg) => isDegraded(leg.snap))) return 'straight';
		return awaitsHeights ? 'finding' : 'uncolored';
	}
	if (isRouting(draft)) return 'finding';
	return draft.legs.some((leg) => leg.snap.status === 'snapped') ? 'uncolored' : 'straight';
}

function withoutHeight({ latitude, longitude, startsSegment }: RoutePoint): RoutePoint {
	return startsSegment === undefined
		? { latitude, longitude }
		: { latitude, longitude, startsSegment };
}
