//
// How much of a line runs on each surface and at each difficulty, and where,
// measured as the iOS app measures it (TrailBreakdown.swift): the line is
// sampled every 20 meters or so, each sample is put on the nearest trail
// within 25 meters, and the trail's tags say what that stretch is.
//
// - A sample sits at the middle of its stretch, never on a junction, where
//   two differently tagged ways meet and either would do.
// - A sample stays on the way the one before it was on unless another is
//   more than 5 meters nearer, so a line between a path and the road beside
//   it is not read as half on each.
// - A leg a pause opened is never sampled: the ground across it was crossed
//   by car or by lift, or not at all. The run before a pause ends there.
// - A stretch with no trail near it is `unmapped`, never moved to one.
//
// One walk gives the surface breakdown, the difficulty breakdown and the
// difficulty runs the line is colored by, so a stretch drawn red is the red
// share of the bar. The app walks twice over one graph, to the same answer.
//

import { distanceMeters, interpolate, type Coordinate } from '#lib/general/geodesy.ts';
import {
	DIFFICULTIES,
	difficultyOf,
	isSurveyed,
	SURFACES,
	surfaceOf,
	type SacGrade,
	type TrailDifficulty,
	type TrailSurface
} from './trail-categories.ts';
import { TrailGraphIndex } from './trail-graph-index.ts';
import { isEmptyGraph, type TrailGraph } from './trail-graph.ts';

/**
 * A point of a line, as this reads it: where it is, and whether a pause comes
 * before it. A hike's `RoutePoint` is one.
 */
export interface TrailRoutePoint extends Coordinate {
	/** The line does not go on from the point before: the hiker paused. */
	readonly startsSegment?: boolean;
}

/** How much of the line is in one category. */
interface TrailShare<Category> {
	readonly category: Category;
	readonly meters: number;
	/** Of the breakdown's `totalMeters`, from 0 to 1. */
	readonly fraction: number;
}

export interface TrailBreakdown<Category> {
	/**
	 * Every category with a share of the line: the surveyed ones first, then
	 * the longest first, then in the categories' own order. The first is what
	 * the line mostly was, and `unknown` and `unmapped` always come last.
	 */
	readonly shares: readonly TrailShare<Category>[];
	/**
	 * The line as the walk measured it, which is the sum of the shares, and
	 * not the hike's own distance. It leaves out every leg a pause opened.
	 */
	readonly totalMeters: number;
	/** How much of the line OpenStreetMap describes, from 0 to 1. */
	readonly surveyedFraction: number;
}

/** One unbroken stretch of the line in one category. */
interface TrailCategoryRun<Category> {
	readonly category: Category;
	/** From where its first sample starts to where its last ends, through the line's points between. */
	readonly coordinates: readonly Coordinate[];
	/** The same stretch as distances along the line, which a leg a pause opened adds nothing to. */
	readonly meters: { readonly start: number; readonly end: number };
}

/**
 * What OpenStreetMap says of a line. A breakdown is `null` where nothing was
 * measured: a line of one point, a graph with no trail, or no leg walked.
 */
export interface TrailAnalysis {
	readonly surface: TrailBreakdown<TrailSurface> | null;
	readonly difficulty: TrailBreakdown<TrailDifficulty> | null;
	/** End distances of successive surfaces for the elevation chart. */
	readonly surfaceRuns: readonly { readonly category: TrailSurface; readonly end: number }[];
	/** Every stretch of one SAC grade, in order: the stretches the line is colored by. */
	readonly difficultyRuns: readonly TrailCategoryRun<SacGrade>[];
}

/** How far a sample may be from a trail and still be on it (TrailBreakdown.swift:140). */
const TOLERANCE_METERS = 25;
/** The stretch a sample stands for (TrailBreakdown.swift:152). */
const SAMPLING_STEP_METERS = 20;
/** How much nearer another way has to be to take a sample off its way (TrailBreakdown.swift:162). */
const WAY_STICKINESS_METERS = 5;
/** The most samples one leg gives, so a corrupt point cannot become an endless loop (:165). */
const MAXIMUM_STEPS_PER_LEG = 512;

/** One sample: a stretch of a leg, and the edge of the trail under it, if any. */
interface Sample {
	readonly edge: number | null;
	readonly from: Coordinate;
	readonly to: Coordinate;
	readonly step: number;
	readonly steps: number;
	readonly meters: number;
	/** Whether a pause opened a leg since the sample before. */
	readonly resumesAfterPause: boolean;
}

/** The surfaces, the difficulties and the difficulty runs of `route` over `graph`, from one walk. */
export function analyzeTrail(route: readonly TrailRoutePoint[], graph: TrailGraph): TrailAnalysis {
	if (route.length < 2 || isEmptyGraph(graph)) return NOTHING_MEASURED;
	const index = new TrailGraphIndex(graph);
	if (index.edges.length === 0) return NOTHING_MEASURED;
	const surfaceMeters = new Map<TrailSurface, number>();
	const difficultyMeters = new Map<TrailDifficulty, number>();
	const surfaceRuns: { category: TrailSurface; end: number }[] = [];
	let traveled = 0;
	const runs = new RunBuilder<TrailDifficulty>();
	// What each edge is, read off its tags the first time a sample lands on it.
	const surfaces: (TrailSurface | undefined)[] = [];
	const difficulties: (TrailDifficulty | undefined)[] = [];
	walk(route, index, (sample) => {
		const edge = sample.edge === null ? undefined : index.edges[sample.edge];
		let surface: TrailSurface = 'unmapped';
		let difficulty: TrailDifficulty = 'unmapped';
		if (sample.edge !== null && edge !== undefined) {
			surface = surfaces[sample.edge] ??= surfaceOf(edge.tags);
			difficulty = difficulties[sample.edge] ??= difficultyOf(edge.tags);
		}
		surfaceMeters.set(surface, (surfaceMeters.get(surface) ?? 0) + sample.meters);
		difficultyMeters.set(difficulty, (difficultyMeters.get(difficulty) ?? 0) + sample.meters);
		traveled += sample.meters;
		const last = surfaceRuns.at(-1);
		if (last?.category === surface) last.end = traveled;
		else surfaceRuns.push({ category: surface, end: traveled });
		runs.add(difficulty, sample);
	});
	return {
		surface: breakdownOf(surfaceMeters, SURFACES),
		difficulty: breakdownOf(difficultyMeters, DIFFICULTIES),
		surfaceRuns,
		difficultyRuns: runs.finish().filter(isGraded)
	};
}

const NOTHING_MEASURED: TrailAnalysis = {
	surface: null,
	difficulty: null,
	surfaceRuns: [],
	difficultyRuns: []
};

/** Ends accumulate fractions of legs. Roundoff at the last point still reads the last surface. */
export function surfaceAt(runs: TrailAnalysis['surfaceRuns'], meters: number) {
	let low = 0;
	let high = runs.length - 1;
	while (low < high) {
		const middle = Math.floor((low + high) / 2);
		if ((runs[middle]?.end ?? 0) < meters) low = middle + 1;
		else high = middle;
	}
	return runs[low]?.category;
}

function isGraded(run: TrailCategoryRun<TrailDifficulty>): run is TrailCategoryRun<SacGrade> {
	return isSurveyed(run.category);
}

/**
 * The breakdown of `metersByCategory`, its categories in `order` where two
 * cover the same distance, or `null` when it covers none
 * (TrailBreakdown.swift:102-125).
 */
export function breakdownOf<Category extends TrailSurface | TrailDifficulty>(
	metersByCategory: ReadonlyMap<Category, number>,
	order: readonly Category[]
): TrailBreakdown<Category> | null {
	let totalMeters = 0;
	for (const meters of metersByCategory.values()) totalMeters += meters;
	if (!(totalMeters > 0)) return null;
	const shares = [...metersByCategory]
		.filter(([, meters]) => meters > 0)
		.map(([category, meters]) => ({ category, meters, fraction: meters / totalMeters }))
		.sort(
			(first, second) =>
				Number(isSurveyed(second.category)) - Number(isSurveyed(first.category)) ||
				second.meters - first.meters ||
				order.indexOf(first.category) - order.indexOf(second.category)
		);
	let surveyedFraction = 0;
	for (const share of shares) if (isSurveyed(share.category)) surveyedFraction += share.fraction;
	return { shares, totalMeters, surveyedFraction };
}

/**
 * Every sample along `route`, in order, each with the trail edge under it or
 * none (TrailBreakdown.swift:272-336).
 */
function walk(
	route: readonly TrailRoutePoint[],
	index: TrailGraphIndex,
	visit: (sample: Sample) => void
): void {
	let previousWay: number | null = null;
	let resumesAfterPause = false;
	for (let leg = 1; leg < route.length; leg += 1) {
		const from = route[leg - 1];
		const to = route[leg];
		if (from === undefined || to === undefined) continue;
		if (to.startsSegment === true) {
			resumesAfterPause = true;
			continue;
		}
		const meters = distanceMeters(from, to);
		// A leg of no length is no sample, and the pause before it is still to be said.
		if (!(Number.isFinite(meters) && meters > 0)) continue;
		const steps = Math.min(
			Math.max(Math.ceil(meters / SAMPLING_STEP_METERS), 1),
			MAXIMUM_STEPS_PER_LEG
		);
		for (let step = 0; step < steps; step += 1) {
			const middle = interpolate(from, to, (step + 0.5) / steps);
			const preferring =
				previousWay === null ? undefined : { wayId: previousWay, meters: WAY_STICKINESS_METERS };
			const edge = index.nearestEdge(middle, TOLERANCE_METERS, preferring);
			previousWay = edge === null ? null : (index.edges[edge]?.wayId ?? null);
			visit({ edge, from, to, step, steps, meters: meters / steps, resumesAfterPause });
			resumesAfterPause = false;
		}
	}
}

/**
 * Folds samples into runs as they come (TrailBreakdown.swift:451-492). A run
 * goes on through a sample of its category unless a pause came between, and
 * adds a point only where a sample ends on one of the line's own: the steps
 * between two points are on one straight line. Where a run ends between two
 * points, it ends where its last sample does, which is where the next run
 * starts, within a sample of where the tagging changes.
 */
class RunBuilder<Category> {
	readonly #runs: TrailCategoryRun<Category>[] = [];
	#category: Category | null = null;
	#coordinates: Coordinate[] = [];
	/** The last sample, when it ended between two of the line's points. */
	#pending: Sample | null = null;
	/** How much line the samples so far covered, and how much when this run began. */
	#traveled = 0;
	#runStart = 0;

	add(category: Category, sample: Sample): void {
		if (category !== this.#category || sample.resumesAfterPause) {
			this.#close();
			this.#category = category;
			this.#coordinates = [startOf(sample)];
			this.#runStart = this.#traveled;
		}
		this.#traveled += sample.meters;
		if (sample.step === sample.steps - 1) {
			this.#coordinates.push(endOf(sample));
			this.#pending = null;
		} else {
			this.#pending = sample;
		}
	}

	finish(): TrailCategoryRun<Category>[] {
		this.#close();
		return this.#runs;
	}

	#close(): void {
		const category = this.#category;
		if (category === null) return;
		if (this.#pending !== null) this.#coordinates.push(endOf(this.#pending));
		if (this.#coordinates.length > 1) {
			this.#runs.push({
				category,
				coordinates: this.#coordinates,
				meters: { start: this.#runStart, end: this.#traveled }
			});
		}
		this.#category = null;
		this.#coordinates = [];
		this.#pending = null;
	}
}

/** Where a sample's stretch starts: on the line's own point for the first of a leg. */
function startOf({ from, to, step, steps }: Sample): Coordinate {
	return step === 0 ? coordinateOf(from) : interpolate(from, to, step / steps);
}

/** Where a sample's stretch ends: on the line's own point for the last of a leg. */
function endOf({ from, to, step, steps }: Sample): Coordinate {
	return step === steps - 1 ? coordinateOf(to) : interpolate(from, to, (step + 1) / steps);
}

/** The point alone, without whatever else the line's point carries. */
function coordinateOf({ latitude, longitude }: Coordinate): Coordinate {
	return { latitude, longitude };
}
