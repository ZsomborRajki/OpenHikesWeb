import { describe, expect, it } from 'vitest';
import { distanceMeters, pathLengthMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import {
	surfaceAt,
	analyzeTrail,
	breakdownOf,
	type TrailBreakdown,
	type TrailRoutePoint
} from './trail-breakdown.ts';
import { SURFACES, type TrailSurface } from './trail-categories.ts';
import type { TrailTags } from './trail-graph-square-file.ts';
import { EMPTY_TRAIL_GRAPH, type TrailGraph } from './trail-graph.ts';

const METERS_PER_DEGREE_LONGITUDE = 74_933;
const METERS_PER_DEGREE_LATITUDE = 111_195;
const LONGITUDE = 12.86;
const SOUTH = 47.63;
const JUNCTION = 47.631;
const NORTH = 47.632;

/** Ways from `[way, highway, tags, ...points]`, each point a node of its own id: the app's suites' graphs. */
function graphOf(
	ways: readonly (readonly [number, string, TrailTags, ...(readonly [number, Coordinate])[]])[]
): TrailGraph {
	const nodes = new Map<number, { id: number } & Coordinate>();
	const edges: TrailGraph['edges'][number][] = [];
	for (const [wayId, highway, tags, ...points] of ways) {
		for (const [id, point] of points) nodes.set(id, { id, ...point });
		for (const [segmentIndex, [[from, start], [to, end]]] of [...adjacentPairs(points)].entries()) {
			const lengthMeters = distanceMeters(start, end);
			edges.push({
				wayId,
				segmentIndex,
				fromNodeId: from,
				toNodeId: to,
				lengthMeters,
				highway,
				tags
			});
		}
	}
	return { nodes: [...nodes.values()].sort((a, b) => a.id - b.id), edges };
}

function at(latitude: number, longitude = LONGITUDE): Coordinate {
	return { latitude, longitude };
}

function eastOf(meters: number): number {
	return LONGITUDE + meters / METERS_PER_DEGREE_LONGITUDE;
}

function route(latitudes: readonly number[], longitude = LONGITUDE): TrailRoutePoint[] {
	return latitudes.map((latitude) => at(latitude, longitude));
}

/** The line's length, leaving out every leg a pause opened. */
function walkedMeters(line: readonly TrailRoutePoint[]): number {
	let meters = 0;
	for (const [from, to] of adjacentPairs(line))
		if (to.startsSegment !== true) meters += distanceMeters(from, to);
	return meters;
}

/** Two ways meeting end to end: gravel to the south, asphalt to the north, graded hiking and alpine. */
const SPLIT = graphOf([
	[10, 'path', { surface: 'gravel', sacScale: 'hiking' }, [1, at(SOUTH)], [2, at(JUNCTION)]],
	[11, 'path', { surface: 'asphalt', sacScale: 'alpine_hiking' }, [2, at(JUNCTION)], [3, at(NORTH)]]
]);

const ALONG_THE_SPLIT = route([0, 1, 2, 3, 4].map((step) => SOUTH + step * 0.0005));

function categoriesOf<Category>(breakdown: TrailBreakdown<Category> | null): Category[] {
	return breakdown?.shares.map((share) => share.category) ?? [];
}

describe('a trail breakdown', () => {
	it('reads the surface at a chart distance, including the end of the last leg', () => {
		const { surfaceRuns } = analyzeTrail(ALONG_THE_SPLIT, SPLIT);
		expect(surfaceAt(surfaceRuns, 0)).toBe('gravel');
		expect(surfaceAt(surfaceRuns, 180)).toBe('paved');
		expect(surfaceAt(surfaceRuns, walkedMeters(ALONG_THE_SPLIT))).toBe('paved');
		expect(surfaceAt([], 10)).toBeUndefined();
	});
	it('puts surveyed categories first, then the longest, then in their own order', () => {
		const breakdown = breakdownOf(
			new Map<TrailSurface, number>([
				['unmapped', 500],
				['paved', 100],
				['ground', 300],
				['gravel', 100]
			]),
			SURFACES
		);

		expect(categoriesOf(breakdown)).toEqual(['ground', 'paved', 'gravel', 'unmapped']);
	});

	it('gives fractions of the measured total, which add up to one', () => {
		const breakdown = breakdownOf(
			new Map<TrailSurface, number>([
				['paved', 250],
				['ground', 750]
			]),
			SURFACES
		);

		expect(breakdown?.totalMeters).toBe(1000);
		expect(breakdown?.shares.reduce((total, share) => total + share.fraction, 0)).toBeCloseTo(1, 9);
	});

	it('leaves both ways of not knowing out of the surveyed fraction', () => {
		const breakdown = breakdownOf(
			new Map<TrailSurface, number>([
				['gravel', 600],
				['unknown', 200],
				['unmapped', 200]
			]),
			SURFACES
		);

		expect(breakdown?.surveyedFraction).toBeCloseTo(0.6, 9);
	});

	it('drops a category of no length, and is nothing when every one is', () => {
		const rockless = new Map<TrailSurface, number>([
			['paved', 100],
			['rock', 0]
		]);

		expect(breakdownOf(rockless, SURFACES)?.shares).toHaveLength(1);
		expect(breakdownOf(new Map<TrailSurface, number>(), SURFACES)).toBeNull();
		expect(breakdownOf(new Map<TrailSurface, number>([['paved', 0]]), SURFACES)).toBeNull();
	});

	it('splits a line over two differently tagged ways between them', () => {
		const { surface, difficulty } = analyzeTrail(ALONG_THE_SPLIT, SPLIT);

		expect(categoriesOf(surface).sort()).toEqual(['gravel', 'paved']);
		expect(surface?.shares[0]?.meters).toBeCloseTo(surface?.shares[1]?.meters ?? 0, 0);
		expect(surface?.shares.every((share) => Math.abs(share.fraction - 0.5) < 0.02)).toBe(true);
		expect(surface?.surveyedFraction).toBeCloseTo(1, 9);
		expect(categoriesOf(difficulty).sort()).toEqual(['alpine_hiking', 'hiking']);
	});

	it('counts a stretch with no trail under it as unmapped, rather than moving it onto one', () => {
		const { surface, difficulty, difficultyRuns } = analyzeTrail(
			route([SOUTH, JUNCTION, NORTH], eastOf(500)),
			SPLIT
		);

		expect(categoriesOf(surface)).toEqual(['unmapped']);
		expect(surface?.surveyedFraction).toBe(0);
		expect(categoriesOf(difficulty)).toEqual(['unmapped']);
		expect(difficultyRuns).toEqual([]);
	});

	it('reads a trail with no surface of its own by its tracktype', () => {
		const graph = graphOf([[10, 'track', { tracktype: 'grade2' }, [1, at(SOUTH)], [2, at(NORTH)]]]);

		expect(categoriesOf(analyzeTrail(route([47.6302, 47.6318]), graph).surface)).toEqual([
			'gravel'
		]);
	});

	it('reads a trail with no tags as unknown', () => {
		const graph = graphOf([[10, 'path', {}, [1, at(SOUTH)], [2, at(NORTH)]]]);

		const { surface, difficulty } = analyzeTrail(route([47.6302, 47.6318]), graph);

		expect(categoriesOf(surface)).toEqual(['unknown']);
		expect(categoriesOf(difficulty)).toEqual(['unknown']);
		expect(surface?.surveyedFraction).toBe(0);
	});

	it('stays on the way it walks when a parallel one is barely nearer', () => {
		const graph = graphOf([
			[10, 'path', { surface: 'gravel' }, [1, at(47.63)], [2, at(47.6325)]],
			[11, 'path', { surface: 'asphalt' }, [3, at(47.63, eastOf(12))], [4, at(47.6325, eastOf(12))]]
		]);
		const drifting = [at(47.63), at(47.6305), at(47.631, eastOf(7)), at(47.632, eastOf(7))];

		expect(categoriesOf(analyzeTrail(drifting, graph).surface)).toEqual(['gravel']);
	});

	it('leaves a paused transfer out of the breakdown', () => {
		const graph = graphOf([
			[10, 'path', { surface: 'gravel' }, [1, at(47, 12)], [2, at(47.001, 12)]],
			[11, 'path', { surface: 'gravel' }, [3, at(47.011, 12)], [4, at(47.012, 12)]]
		]);
		const line: TrailRoutePoint[] = [
			at(47, 12),
			at(47.001, 12),
			{ ...at(47.011, 12), startsSegment: true },
			at(47.012, 12)
		];

		const { surface } = analyzeTrail(line, graph);

		expect(categoriesOf(surface)).toEqual(['gravel']);
		expect(surface?.totalMeters).toBeCloseTo(walkedMeters(line), 6);
		expect(surface?.totalMeters).toBeLessThan(250);
	});

	it.each([
		['a graph with nothing in it', ALONG_THE_SPLIT, EMPTY_TRAIL_GRAPH],
		['a line of one point', route([SOUTH]), SPLIT],
		[
			'a graph of roads alone',
			ALONG_THE_SPLIT,
			graphOf([[10, 'service', {}, [1, at(SOUTH)], [2, at(NORTH)]]])
		],
		['a line that only pauses', [at(SOUTH), { ...at(NORTH), startsSegment: true }], SPLIT],
		['a line that stands still', route([SOUTH, SOUTH]), SPLIT]
	])('measures nothing over %s', (_, line, graph) => {
		expect(analyzeTrail(line, graph)).toEqual({
			surface: null,
			difficulty: null,
			surfaceRuns: [],
			difficultyRuns: []
		});
	});

	it('samples a long leg along its length, not only at its ends', () => {
		const end = SOUTH + 1000 / METERS_PER_DEGREE_LATITUDE;
		const graph = graphOf([
			[
				10,
				'path',
				{ surface: 'asphalt' },
				[1, at(SOUTH)],
				[2, at(SOUTH + 200 / METERS_PER_DEGREE_LATITUDE)]
			]
		]);

		const { surface } = analyzeTrail(route([SOUTH, end]), graph);

		expect(surface?.shares.find((share) => share.category === 'paved')?.fraction).toBeCloseTo(
			0.2,
			1
		);
		expect(surface?.totalMeters).toBeCloseTo(1000, -1);
	});

	it('runs the difficulty in route order, the two grades meeting at the junction', () => {
		const runs = analyzeTrail(ALONG_THE_SPLIT, SPLIT).difficultyRuns;

		expect(runs.map((run) => run.category)).toEqual(['hiking', 'alpine_hiking']);
		const [first, last] = runs;
		expect(first?.coordinates[0]).toEqual(ALONG_THE_SPLIT[0]);
		expect(last?.coordinates.at(-1)).toEqual(ALONG_THE_SPLIT.at(-1));
		const boundary = first?.coordinates.at(-1);
		expect(last?.coordinates[0]).toEqual(boundary);
		expect(distanceMeters(boundary ?? at(0), at(JUNCTION))).toBeLessThanOrEqual(20);
	});

	it('says how far along the line each run runs, the next starting where the last ended', () => {
		const runs = analyzeTrail(ALONG_THE_SPLIT, SPLIT).difficultyRuns;

		expect(runs).toHaveLength(2);
		expect(runs[0]?.meters.start).toBe(0);
		expect(runs[0]?.meters.end).toBe(runs[1]?.meters.start);
		expect(runs[1]?.meters.end).toBeCloseTo(pathLengthMeters(ALONG_THE_SPLIT), 6);
		for (const run of runs) {
			expect(run.meters.end - run.meters.start).toBeCloseTo(pathLengthMeters(run.coordinates), 1);
		}
	});

	it('runs over exactly the meters the breakdown gives each grade', () => {
		const line = route([SOUTH, 47.63073, 47.63142, NORTH]);

		const { difficulty, difficultyRuns } = analyzeTrail(line, SPLIT);

		const drawn = new Map<string, number>();
		for (const run of difficultyRuns) {
			drawn.set(run.category, (drawn.get(run.category) ?? 0) + pathLengthMeters(run.coordinates));
		}
		expect([...drawn.keys()].sort()).toEqual(categoriesOf(difficulty).sort());
		for (const share of difficulty?.shares ?? []) {
			expect(drawn.get(share.category)).toBeCloseTo(share.meters, 1);
		}
	});

	it('draws a run along one straight leg from its two ends alone', () => {
		const runs = analyzeTrail(route([SOUTH, 47.63095]), SPLIT).difficultyRuns;

		expect(runs).toHaveLength(1);
		expect(runs[0]?.coordinates).toHaveLength(2);
	});

	it('leaves out a stretch with no trail under it, ending and starting the runs either side', () => {
		const line = [
			at(SOUTH),
			at(47.6305),
			at(47.6305, eastOf(1000)),
			at(47.6306, eastOf(1000)),
			at(47.6306),
			at(47.6308)
		];

		const runs = analyzeTrail(line, SPLIT).difficultyRuns;

		expect(runs.map((run) => run.category)).toEqual(['hiking', 'hiking']);
		expect((runs[1]?.meters.start ?? 0) - (runs[0]?.meters.end ?? 0)).toBeGreaterThan(1900);
	});

	it('ends a run at a pause, even where the same grade goes on after it', () => {
		const line = route([SOUTH, 47.6302, 47.6304, 47.6306, 47.6308]).map((point, index) =>
			index === 3 ? { ...point, startsSegment: true } : point
		);

		const runs = analyzeTrail(line, SPLIT).difficultyRuns;

		expect(runs.map((run) => run.category)).toEqual(['hiking', 'hiking']);
		expect(runs[0]?.coordinates.at(-1)?.latitude).toBe(47.6304);
		expect(runs[1]?.coordinates[0]?.latitude).toBe(47.6306);
		const drawn = runs.reduce((total, run) => total + pathLengthMeters(run.coordinates), 0);
		expect(drawn).toBeCloseTo(walkedMeters(line), 6);
	});

	it('ends a run at a pause the walk resumes from on a repeated point', () => {
		const line = route([SOUTH, 47.6302, 47.6304, 47.6306, 47.6306, 47.6308]).map((point, index) =>
			index === 3 ? { ...point, startsSegment: true } : point
		);

		const runs = analyzeTrail(line, SPLIT).difficultyRuns;

		expect(runs.map((run) => run.category)).toEqual(['hiking', 'hiking']);
		expect(runs[0]?.coordinates.at(-1)?.latitude).toBe(47.6304);
	});

	it('draws a run on plain points, whatever else the line’s points carry', () => {
		const line = ALONG_THE_SPLIT.map((point) => ({ ...point, elevation: 600 }));

		const runs = analyzeTrail(line, SPLIT).difficultyRuns;

		expect(runs[0]?.coordinates[0]).toEqual(at(SOUTH));
	});
});
