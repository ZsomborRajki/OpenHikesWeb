import { describe, expect, it } from 'vitest';
import { distanceMeters } from '#lib/general/geodesy.ts';
import type { RoutePoint } from '#lib/hikes/route.ts';
import type { ShadedRun } from '#lib/hikes/shaded-run.ts';
import type { TrailAnalysis } from '#lib/routing/trail-breakdown.ts';
import type { TrailGraph } from '#lib/routing/trail-graph.ts';
import { legKey, straightRoute } from '#lib/routing/trail-leg-router.ts';
import {
	applyingRoute,
	beginningRouting,
	draftOf,
	EMPTY_DRAFT,
	routeCoordinates
} from './trail-draft.ts';
import { answerFor, spot, stopNamed } from './trail-maker.fixtures.ts';
import {
	measuredTrail,
	trailColoringState,
	trailShades,
	withoutDegradedHeights
} from './trail-shading.ts';

/** One alpine path through `spot(0)` to `spot(3)`, a node at each. */
const ALPINE_PATH: TrailGraph = {
	nodes: [0, 1, 2, 3].map((step) => ({ id: step + 1, ...spot(step) })),
	edges: [0, 1, 2].map((step) => ({
		wayId: 7,
		segmentIndex: step,
		fromNodeId: step + 1,
		toNodeId: step + 2,
		lengthMeters: distanceMeters(spot(step), spot(step + 1)),
		highway: 'path',
		tags: { sacScale: 'alpine_hiking' }
	}))
};

/** A drawing of three stops, its first leg snapped and its second given no path. */
function drawing() {
	let draft = draftOf([stopNamed('a', 0), stopNamed('b', 10), stopNamed('c', 20)], EMPTY_DRAFT);
	const [first, second] = draft.legs;
	if (first === undefined || second === undefined) throw new Error('Three stops have two legs.');
	draft = beginningRouting(draft, [first.key, second.key]);
	draft = applyingRoute(draft, first.ends, answerFor(first.ends));
	draft = applyingRoute(
		draft,
		second.ends,
		answerFor(second.ends, { status: 'unmapped', gap: 'noPathBetween' })
	);
	return draft;
}

/** `route` climbing 30 m a point: as steep as any scale goes. */
function climbing(route: readonly { latitude: number; longitude: number }[]): RoutePoint[] {
	return route.map((point, index) => ({ ...point, elevation: 500 + index * 300 }));
}

const RUN: ShadedRun = {
	shade: 'hard',
	coordinates: [spot(0), spot(1)],
	startMeters: 0,
	endMeters: 750
};

describe('trail shading', () => {
	it('clears the heights of a leg no path joins, its ends included', () => {
		const draft = drawing();
		const route = climbing(routeCoordinates(draft));

		const cleared = withoutDegradedHeights(route, draft.legs);

		expect(cleared.map((point) => point.elevation !== undefined)).toEqual([
			true,
			true,
			false,
			false
		]);
		expect(cleared[3]).toEqual(spot(20));
	});

	it('colors only the legs with a path by steepness, and leaves the straight one alone', () => {
		const draft = drawing();
		const route = climbing(routeCoordinates(draft));

		const runs = trailShades(route, draft.legs, 'elevation', null);

		expect(runs.length).toBeGreaterThan(0);
		expect(
			runs.every((run) => run.coordinates.every((point) => point.longitude <= spot(10).longitude))
		).toBe(true);
	});

	it('colors by difficulty from the trail it is handed, and by nothing at None', () => {
		const draft = drawing();
		const route = routeCoordinates(draft);
		const trail: TrailAnalysis = {
			surface: null,
			difficulty: null,
			surfaceRuns: [],
			difficultyRuns: [
				{
					category: 'alpine_hiking',
					coordinates: [spot(0), spot(5)],
					meters: { start: 0, end: 3700 }
				}
			]
		};

		expect(trailShades(route, draft.legs, 'difficulty', trail).map((run) => run.shade)).toEqual([
			'hard'
		]);
		expect(trailShades(route, draft.legs, 'difficulty', null)).toEqual([]);
		expect(trailShades(climbing(route), draft.legs, 'off', trail)).toEqual([]);
	});

	it('keeps where a stop’s point paused the line', () => {
		const route: RoutePoint[] = [
			{ ...spot(0), elevation: 500 },
			{ ...spot(1), elevation: 520, startsSegment: true }
		];
		const draft = draftOf([stopNamed('a', 0), stopNamed('b', 1)], EMPTY_DRAFT);
		const degraded = applyingRoute(
			beginningRouting(draft, [legKey({ start: spot(0), end: spot(1) })]),
			{ start: spot(0), end: spot(1) },
			answerFor({ start: spot(0), end: spot(1) }, { status: 'refused' })
		);

		expect(withoutDegradedHeights(route, degraded.legs)).toEqual([
			spot(0),
			{ ...spot(1), startsSegment: true }
		]);
	});

	it('measures the trail under every leg but one no path joins, each stretch where it lies', () => {
		const stops = [0, 1, 2, 3].map((step) => stopNamed(String(step), step));
		const straight = draftOf(stops, { ...EMPTY_DRAFT, followsPaths: false });
		const [, middle] = straight.legs;
		if (middle === undefined) throw new Error('Four stops have three legs.');
		const draft = applyingRoute(
			beginningRouting(straight, [middle.key]),
			middle.ends,
			straightRoute(middle.ends, { status: 'unmapped', gap: 'noPathBetween' })
		);
		const leg = distanceMeters(spot(0), spot(1));

		const runs = measuredTrail(routeCoordinates(draft), draft.legs, ALPINE_PATH).difficultyRuns;

		expect(runs.map((run) => run.category)).toEqual(['alpine_hiking', 'alpine_hiking']);
		expect(runs[0]?.meters.start).toBeCloseTo(0, 6);
		expect(runs[0]?.meters.end).toBeCloseTo(leg, 0);
		expect(runs[1]?.meters.start).toBeCloseTo(2 * leg, 0);
		expect(runs[1]?.meters.end).toBeCloseTo(3 * leg, 0);
		expect(runs[1]?.coordinates.at(0)?.longitude).toBeCloseTo(spot(2).longitude, 6);
	});

	it('measures the whole line when no leg is degraded', () => {
		const stops = [0, 3].map((step) => stopNamed(String(step), step));
		const draft = draftOf(stops, { ...EMPTY_DRAFT, followsPaths: false });

		const runs = measuredTrail(routeCoordinates(draft), draft.legs, ALPINE_PATH).difficultyRuns;

		expect(runs.map((run) => Math.round(run.meters.end))).toEqual([
			Math.round(distanceMeters(spot(0), spot(3)))
		]);
	});

	it('says where the colors stand: drawn, on their way, wanting a line, or not coming', () => {
		const line = drawing();
		const waiting = beginningRouting(line, []);
		const routing = beginningRouting(draftOf([stopNamed('a', 0), stopNamed('b', 1)], EMPTY_DRAFT), [
			legKey({ start: spot(0), end: spot(1) })
		]);
		const lone = draftOf([stopNamed('a', 0)], EMPTY_DRAFT);

		expect(trailColoringState('elevation', [RUN], line, false)).toBe('colored');
		expect(trailColoringState('elevation', [], waiting, true)).toBe('finding');
		expect(trailColoringState('elevation', [], waiting, false)).toBe('uncolored');
		expect(trailColoringState('difficulty', [], routing, false)).toBe('finding');
		expect(trailColoringState('difficulty', [], line, true)).toBe('uncolored');
		expect(trailColoringState('off', [], routing, true)).toBe('uncolored');
		expect(trailColoringState('difficulty', [], lone, false)).toBe('noLine');
	});

	it('says no leg is one the coloring colors where every leg is drawn straight', () => {
		const stops = [stopNamed('a', 0), stopNamed('b', 1)];
		const ends = { start: spot(0), end: spot(1) };
		const unmapped = applyingRoute(
			beginningRouting(draftOf(stops, EMPTY_DRAFT), [legKey(ends)]),
			ends,
			straightRoute(ends, { status: 'unmapped', gap: 'tooFarApart' })
		);
		const freehand = draftOf(stops, { ...EMPTY_DRAFT, followsPaths: false });

		expect(trailColoringState('elevation', [], unmapped, true)).toBe('straight');
		expect(trailColoringState('difficulty', [], unmapped, false)).toBe('straight');
		expect(trailColoringState('difficulty', [], freehand, false)).toBe('straight');
		expect(trailColoringState('elevation', [], freehand, false)).toBe('uncolored');
		expect(trailColoringState('off', [], unmapped, false)).toBe('uncolored');
	});
});
