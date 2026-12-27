//
// How steep each stretch of a hike's line is, from the heights its own
// points carry: a port of the iOS app's `RouteSteepness`
// (OpenHikes/Map/RouteSteepness.swift), constant for constant and tie-break
// for tie-break, so a climb is the same color on the phone and here.
//
// A grade is measured over a window of route rather than point to point.
// Neighboring fixes a few meters apart disagree about height by more than the
// ground between them rises, so a point-to-point slope paints a level track in
// every color of the scale. The heights are averaged over a short stretch of
// route first, and the grade is then taken across 200 m. A stretch shorter
// than 300 m takes the color of the one beside it nearest its own, so the line
// reads as a few long climbs rather than a flicker. Up and down count alike: a
// steep descent is as hard on the knees as the climb is on the lungs.
//
// Only the bookkeeping is the web's own. The app finds the next short stretch
// to merge by looking at every stretch, again after each merge; a document
// can carry 150,000 points and thousands of stretches, so a heap finds it
// here, in the same order.
//

import { distanceMeters } from '#lib/general/geodesy.ts';
import { MinHeap } from '#lib/general/min-heap.ts';
import { ROUTE_SHADES, type RouteShade } from '#lib/map/route-shade.ts';
import { routePieceRanges, type RoutePoint } from './route.ts';
import type { ShadedRun } from './shaded-run.ts';

/** How much route one grade is measured across: the app's `windowMeters`. */
const WINDOW_METERS = 200;
/** How far along the route either side of a point its height is averaged over: the app's `smoothingRadiusMeters`. */
const SMOOTHING_RADIUS_METERS = 50;
/** The shortest stretch drawn in a color of its own: the app's `minimumStretchMeters`. */
const MINIMUM_STRETCH_METERS = 300;
/**
 * The grade, in percent either way, at which each step of the scale after the
 * first begins: the app's `thresholdsPercent`. Round numbers, so the key can
 * print them.
 */
const THRESHOLDS_PERCENT = [10, 15, 20, 30, 40] as const;

/** Where a grade, in percent and either way, falls on the scale. */
export function shadeForGrade(gradePercent: number): RouteShade {
	const step = THRESHOLDS_PERCENT.findIndex((threshold) => Math.abs(gradePercent) < threshold);
	// Past the last threshold there is no step to find, and the grade is the hardest.
	return ROUTE_SHADES[step] ?? 'hardest';
}

/** The least grade, in percent, drawn in `shade`: what the key prints under it. */
export function lowerBoundPercent(shade: RouteShade): number {
	// The easiest step has no threshold before it.
	return THRESHOLDS_PERCENT[ROUTE_SHADES.indexOf(shade) - 1] ?? 0;
}

/** The route's own numbers, worked out once and read by index. */
interface Measures {
	/** Each point's height, or NaN where it has none. */
	readonly heights: readonly number[];
	/** The ground from the point before to each point, pause or not. The first point's is 0. */
	readonly legs: readonly number[];
	/** How far along the route each point is, a paused leg counting nothing, as `legMeters` measures. */
	readonly along: readonly number[];
}

/**
 * Every stretch of `route` that has heights to measure, in order, each at one
 * step of the scale. Neighbors share the point between them.
 *
 * A pause ends a stretch, and the next starts on the point the pause ended
 * at: the height across it was carried by car or by lift, not walked. A point
 * with no height ends one too, and the line keeps its own color across the
 * gap. A piece of one point has no slope, and no color.
 */
export function steepnessRuns(route: readonly RoutePoint[]): ShadedRun[] {
	const measures = measured(route);
	const heights = smoothedFrom(measures, route);
	const builder = new StretchBuilder(heights);
	walkGrades(route, measures, heights, (start, end, length, tail) => {
		if (tail) builder.closeTail(start, end, length);
		else builder.add(start, end, length);
	});
	return absorbingShort(builder.stretches).map(({ shade, start, end }) => ({
		shade,
		coordinates: route.slice(start, end + 1),
		startMeters: at(measures.along, start),
		endMeters: at(measures.along, end)
	}));
}

/** The signed rise per meter, before the color scale joins short stretches. */
export function gradeReader(route: readonly RoutePoint[]) {
	const measures = measured(route);
	const heights = smoothedFrom(measures, route);
	const ends: number[] = [];
	const grades: { start: number; grade: number }[] = [];
	walkGrades(route, measures, heights, (start, end, length) => {
		if (length <= 0) return;
		ends.push(at(measures.along, end));
		grades.push({
			start: at(measures.along, start),
			grade: (at(heights, end) - at(heights, start)) / length
		});
	});
	return (meters: number) => {
		// At a pause sampleAt reads the point where walking stopped.
		const i = firstIndexPast(ends, meters);
		const index = at(ends, i - 1) === meters ? i - 1 : i;
		const window = grades[index];
		return window && window.start <= meters ? window.grade : null;
	};
}

function walkGrades(
	route: readonly RoutePoint[],
	measures: Measures,
	heights: readonly number[],
	visit: (start: number, end: number, length: number, tail: boolean) => void
) {
	for (const { start, end } of routePieceRanges(route)) {
		let windowStart: number | null = null;
		let windowLength = 0;
		for (let index = start; index < end; index++) {
			if (Number.isNaN(at(heights, index))) {
				if (windowStart !== null) visit(windowStart, index - 1, windowLength, true);
				windowStart = null;
				continue;
			}
			if (windowStart === null) {
				windowStart = index;
				windowLength = 0;
				continue;
			}
			windowLength += at(measures.legs, index);
			if (windowLength < WINDOW_METERS) continue;
			visit(windowStart, index, windowLength, false);
			windowStart = index;
			windowLength = 0;
		}
		if (windowStart !== null) visit(windowStart, end - 1, windowLength, true);
	}
}

/**
 * Each point's height averaged over the route within 50 m of it, or NaN where
 * the point has none.
 *
 * Averaged over distance, not over points: a line's points bunch up on every
 * hairpin and a recording's on every stop, and counting them would pull a
 * point on a steady climb towards the height of the nearest bend. The average
 * never reaches across a gap in the heights or a pause, and near either end
 * of a stretch it narrows to the same distance either side, so a steady climb
 * keeps its grade right to its last point.
 */
export function smoothedHeights(route: readonly RoutePoint[]): number[] {
	return smoothedFrom(measured(route), route);
}

function smoothedFrom(measures: Measures, route: readonly RoutePoint[]): number[] {
	const smoothed = measures.heights.map(() => Number.NaN);
	for (const { start, end } of routePieceRanges(route)) {
		let index = start;
		while (index < end) {
			if (Number.isNaN(at(measures.heights, index))) {
				index += 1;
				continue;
			}
			let stretchEnd = index + 1;
			while (stretchEnd < end && !Number.isNaN(at(measures.heights, stretchEnd))) stretchEnd += 1;
			smoothStretch(measures, index, stretchEnd, smoothed);
			index = stretchEnd;
		}
	}
	return smoothed;
}

/** `smoothedHeights` for the points from `start` up to `end`, every one of which has a height. */
function smoothStretch(measures: Measures, start: number, end: number, smoothed: number[]): void {
	const heights = measures.heights.slice(start, end);
	const along = [0];
	// The area under the profile up to each point, the height running straight between neighbors.
	const areas = [0];
	for (let offset = 1; offset < heights.length; offset++) {
		along.push(at(along, offset - 1) + at(measures.legs, start + offset));
		const run = at(along, offset) - at(along, offset - 1);
		areas.push(at(areas, offset - 1) + (run * (at(heights, offset - 1) + at(heights, offset))) / 2);
	}
	const areaUpTo = (distance: number): number => {
		const next = firstIndexPast(along, distance);
		if (next >= along.length) return at(areas, areas.length - 1);
		const previous = next - 1;
		const covered = distance - at(along, previous);
		const [low, high] = [at(heights, previous), at(heights, next)];
		const reached = low + ((high - low) * covered) / (at(along, next) - at(along, previous));
		return at(areas, previous) + (covered * (low + reached)) / 2;
	};
	const total = at(along, along.length - 1);
	along.forEach((traveled, offset) => {
		const radius = Math.min(SMOOTHING_RADIUS_METERS, traveled, total - traveled);
		smoothed[start + offset] =
			radius > 0
				? (areaUpTo(traveled + radius) - areaUpTo(traveled - radius)) / (2 * radius)
				: at(heights, offset);
	});
}

function measured(route: readonly RoutePoint[]): Measures {
	const heights: number[] = [];
	const legs: number[] = [];
	const along: number[] = [];
	let previous: RoutePoint | null = null;
	let traveled = 0;
	for (const point of route) {
		const leg = previous === null ? 0 : distanceMeters(previous, point);
		if (point.startsSegment !== true) traveled += leg;
		const { elevation } = point;
		heights.push(elevation !== undefined && Number.isFinite(elevation) ? elevation : Number.NaN);
		legs.push(leg);
		along.push(traveled);
		previous = point;
	}
	return { heights, legs, along };
}

/** One stretch of a single shade, as the route indexes it spans. */
interface Stretch {
	shade: RouteShade;
	start: number;
	end: number;
	length: number;
	/** Whether it begins where the stretch before it ends, rather than after a gap or a pause. */
	joinsPrevious: boolean;
}

/** Joins measured windows into stretches of one shade: the app's `Builder`. */
class StretchBuilder {
	readonly stretches: Stretch[] = [];
	readonly #heights: readonly number[];

	constructor(heights: readonly number[]) {
		this.#heights = heights;
	}

	add(start: number, end: number, length: number): void {
		const [from, to] = [at(this.#heights, start), at(this.#heights, end)];
		if (end <= start || !(length > 0) || Number.isNaN(from) || Number.isNaN(to)) return;
		this.#append(shadeForGrade(((to - from) / length) * 100), start, end, length);
	}

	/**
	 * The window a stretch ends in, which is short of a full one. Under half a
	 * window, it takes the shade before it: a slope over a few meters is the
	 * noise the window exists to average away.
	 */
	closeTail(start: number, end: number, length: number): void {
		if (end <= start) return;
		const previous = this.stretches.at(-1);
		if (length < WINDOW_METERS / 2 && previous?.end === start) {
			this.#append(previous.shade, start, end, length);
		} else {
			this.add(start, end, length);
		}
	}

	#append(shade: RouteShade, start: number, end: number, length: number): void {
		const previous = this.stretches.at(-1);
		const joins = previous?.end === start;
		if (joins && previous.shade === shade) {
			previous.end = end;
			previous.length += length;
		} else {
			this.stretches.push({ shade, start, end, length, joinsPrevious: joins });
		}
	}
}

/** A stretch in a list that loses stretches as they merge. */
interface Linked extends Stretch {
	previous: Linked | null;
	next: Linked | null;
	removed: boolean;
	/** Counts the stretch's changes, so the heap can tell an entry made before one. */
	revision: number;
}

interface Candidate {
	readonly stretch: Linked;
	readonly length: number;
	readonly start: number;
	readonly revision: number;
}

/**
 * `stretches` with each one shorter than 300 m merged into the neighbor whose
 * shade is nearest its own, the longer on a tie and the one before on a tie
 * after that, shortest first and the earliest of equal ones first: the app's
 * `absorbingShort`. A stretch with nothing beside it, between two gaps or two
 * pauses, keeps its own color however short it is.
 */
function absorbingShort(stretches: readonly Stretch[]): Stretch[] {
	const linked: Linked[] = stretches.map((stretch) => ({
		...stretch,
		previous: null,
		next: null,
		removed: false,
		revision: 0
	}));
	for (const [index, stretch] of linked.entries()) {
		stretch.previous = linked[index - 1] ?? null;
		stretch.next = linked[index + 1] ?? null;
	}
	const candidates = new MinHeap<Candidate>(
		(first, second) =>
			first.length < second.length || (first.length === second.length && first.start < second.start)
	);
	const offer = (stretch: Linked) => {
		if (stretch.length < MINIMUM_STRETCH_METERS) {
			candidates.push({
				stretch,
				length: stretch.length,
				start: stretch.start,
				revision: stretch.revision
			});
		}
	};
	linked.forEach(offer);
	for (let candidate = candidates.pop(); candidate !== undefined; candidate = candidates.pop()) {
		const { stretch } = candidate;
		if (stretch.removed || stretch.revision !== candidate.revision) continue;
		// A stretch with no neighbor never gains one: nothing it touches can join it.
		const into = nearestNeighbor(stretch);
		if (into !== null) offer(merged(stretch, into));
	}
	return linked.filter((stretch) => !stretch.removed);
}

/** The neighbor `short` joins whose shade is nearest its own, or `null` when it joins none. */
function nearestNeighbor(short: Linked): Linked | null {
	const before = short.joinsPrevious ? short.previous : null;
	const after = short.next?.joinsPrevious === true ? short.next : null;
	if (before === null || after === null) return before ?? after;
	const apart = (other: Linked) =>
		Math.abs(ROUTE_SHADES.indexOf(other.shade) - ROUTE_SHADES.indexOf(short.shade));
	const [beforeApart, afterApart] = [apart(before), apart(after)];
	if (beforeApart !== afterApart) return afterApart < beforeApart ? after : before;
	return after.length > before.length ? after : before;
}

/**
 * `short` merged into `into`, which then takes in a neighbor of its own shade
 * that it now touches. Answers the stretch that is left.
 */
function merged(short: Linked, into: Linked): Linked {
	unlink(short);
	into.length += short.length;
	if (into === short.previous) {
		into.end = short.end;
	} else {
		into.start = short.start;
		into.joinsPrevious = short.joinsPrevious;
	}
	let kept = into;
	const after = kept.next;
	if (after?.joinsPrevious === true && after.shade === kept.shade) {
		kept.end = after.end;
		kept.length += after.length;
		unlink(after);
	}
	const before = kept.previous;
	if (before !== null && kept.joinsPrevious && before.shade === kept.shade) {
		before.end = kept.end;
		before.length += kept.length;
		unlink(kept);
		kept = before;
	}
	kept.revision += 1;
	return kept;
}

function unlink(stretch: Linked): void {
	stretch.removed = true;
	if (stretch.previous !== null) stretch.previous.next = stretch.next;
	if (stretch.next !== null) stretch.next.previous = stretch.previous;
}

/** The index of the first of `ascending` past `value`, by bisection. */
function firstIndexPast(ascending: readonly number[], value: number): number {
	let low = 0;
	let high = ascending.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (at(ascending, middle) > value) high = middle;
		else low = middle + 1;
	}
	return low;
}

/** `values[index]`, for an index the caller keeps inside `values`. */
function at(values: readonly number[], index: number): number {
	return values[index] ?? Number.NaN;
}
