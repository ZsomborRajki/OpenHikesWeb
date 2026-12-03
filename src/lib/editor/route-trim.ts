//
// A line with its ends cut off, as the iOS app cuts one (RouteTrim.swift):
// what Edit Route keeps of a hike when a handle is dragged inward, or a drive
// at either end is taken off.
//
// WHAT A TRIM KEEPS
//
// Every point between the two cuts, exactly as it was: its place, its height,
// its time, and what it says of the leg arriving at it. A trim routes nothing
// and guesses nothing.
//
// WHERE A CUT FALLS
//
// In meters along the line, on the axis the elevation chart measures: a leg
// a pause opened has no length (`hikes/route-statistics.ts`). A cut between
// two points makes a point of its own on the leg between them, its height
// and time read off the leg's two ends, so a sparse line is cut where the
// handle is. A cut within half a meter of a point takes that point, so a
// handle dragged back to where it was gives the line it was.
//
// Inside a stretch drawn along other ground, whose points carry no time
// (`route-steps.ts`), the time at a cut is read off the timed points either
// side of the stretch, by distance: the hiker crossed it at one pace, as far
// as anyone knows.
//
// A PAUSE AT A CUT
//
// The two points either side of a pause stand at one distance. A line cut
// there ends on the point before the pause, or begins on the point after it:
// never with the pause itself. Except at the line's own two ends, where a
// cut standing on the end keeps every point, and only `EndPauses` can say to
// take the pause there off: a recording paused through the drive home and
// stopped on the first fix after it ends on a pause with nothing walked past
// it.
//

import { interpolate } from '#lib/general/geodesy.ts';
import { legMeters } from '#lib/hikes/route-statistics.ts';
import { plainPoint, withTime, type EditPoint } from './edit-point.ts';

/** How near a cut may come to a point and take that point instead (RouteTrim.swift:56). */
export const SNAP_METERS = 0.5;

/** Which end of a line a cut is. */
export type CutHandle = 'start' | 'end';

/**
 * The ends of a line where a cut standing on the end itself takes off the
 * pause there (RouteTrim.EndPauses): bit 1 the start, bit 2 the end, the
 * app's own raw values.
 */
export type EndPauses = number;

export const NO_END_PAUSES: EndPauses = 0;

/** The bit of `EndPauses` for `handle`'s end. */
export function endPauseOf(handle: CutHandle): EndPauses {
	return handle === 'start' ? 1 : 2;
}

/** Whether `pauses` takes off the pause on `handle`'s end. */
export function takesOffPause(pauses: EndPauses, handle: CutHandle): boolean {
	return (pauses & endPauseOf(handle)) !== 0;
}

/** A stretch of a line, in meters along it. */
export interface Stretch {
	readonly from: number;
	readonly to: number;
}

/**
 * How far along `route` each of its points stands, in meters: one figure a
 * point, never falling, with nothing added for a leg a pause opened.
 */
export function distancesAlong(route: readonly EditPoint[]): number[] {
	const distances: number[] = [];
	let total = 0;
	let previous: EditPoint | undefined;
	for (const point of route) {
		if (previous !== undefined) total += legMeters(previous, point);
		distances.push(total);
		previous = point;
	}
	return distances;
}

/** The index of the first distance past `meters`, or the count when none is. */
export function firstPast(distances: readonly number[], meters: number): number {
	return partition(distances, (distance) => distance > meters);
}

/** The index of the first distance at or past `meters`, or the count when none is. */
export function firstAtOrPast(distances: readonly number[], meters: number): number {
	return partition(distances, (distance) => distance >= meters);
}

/**
 * The part of `route` between two distances along it: see the file header.
 * Empty when the cuts leave less than a line, fewer than two points or no
 * length (RouteTrim.swift:99-140).
 *
 * @param distances `distancesAlong(route)`, which every caller has already.
 */
export function trimmed(
	route: readonly EditPoint[],
	distances: readonly number[],
	{ from, to }: Stretch,
	pauses: EndPauses = NO_END_PAUSES
): EditPoint[] {
	const total = distances.at(-1);
	if (route.length < 2 || distances.length !== route.length || total === undefined) return [];
	const start = Math.min(Math.max(from, 0), total);
	const end = Math.min(Math.max(to, 0), total);
	if (!(end > start)) return [];

	const head = startCut(route, distances, start, start > 0 || takesOffPause(pauses, 'start'));
	const tail = endCut(route, distances, end, end < total || takesOffPause(pauses, 'end'));
	const kept: EditPoint[] = [];
	if (head.made !== null) kept.push(head.made);
	for (let index = head.firstWhole; index <= tail.lastWhole; index++) kept.push(at(route, index));
	if (tail.made !== null) kept.push(tail.made);
	if (kept.length < 2) return [];
	return timedEnds(kept, route, distances, head, tail);
}

/**
 * `kept` with a whole point at either end that has no time given the time
 * the timed points either side of it have, inside a way drawn with no times;
 * and with a first point that is not the line's own naming no pause and no
 * guess, since nothing arrives at the first point of a line.
 */
function timedEnds(
	kept: EditPoint[],
	route: readonly EditPoint[],
	distances: readonly number[],
	head: StartCut,
	tail: EndCut
): EditPoint[] {
	const first = at(kept, 0);
	if (head.made === null && first.seconds === undefined) {
		const index = head.firstWhole;
		kept[0] = withTime(first, timeAt(at(distances, index), index, index, route, distances));
	}
	const last = at(kept, kept.length - 1);
	if (tail.made === null && last.seconds === undefined) {
		const index = tail.lastWhole;
		kept[kept.length - 1] = withTime(
			last,
			timeAt(at(distances, index), index, index, route, distances)
		);
	}
	if (head.made !== null || head.firstWhole > 0) {
		const begun = at(kept, 0);
		kept[0] = plainPoint(begun, begun.seconds, { startsSegment: false, inferred: false });
	}
	return kept;
}

/**
 * How long `route` was being recorded, in seconds: the gaps between its
 * timed points, with every gap a pause opened left out. Points with no time
 * between two that have one are inside the gap (RouteTrim.swift:160-172).
 */
export function recordedSeconds(route: readonly EditPoint[]): number {
	let total = 0;
	let began: number | undefined;
	let isPaused = false;
	for (const point of route) {
		if (point.startsSegment === true) isPaused = true;
		const arrived = point.seconds;
		if (arrived === undefined) continue;
		if (began !== undefined && !isPaused && arrived > began) total += arrived - began;
		began = arrived;
		isPaused = false;
	}
	return total;
}

/**
 * The time `target` meters along the line, on the leg between `lower` and
 * `upper`, read off the nearest timed points either side by distance; none
 * where either side has no time, or a pause stands between them, whose length
 * says nothing of when the hiker was where (RouteTrim.swift:270-287).
 */
export function timeAt(
	target: number,
	lower: number,
	upper: number,
	route: readonly EditPoint[],
	distances: readonly number[]
): number | undefined {
	let before = lower;
	while (before >= 0 && at(route, before).seconds === undefined) before--;
	let after = upper;
	while (after < route.length && at(route, after).seconds === undefined) after++;
	const began = route[before]?.seconds;
	const arrived = route[after]?.seconds;
	if (began === undefined || arrived === undefined) return undefined;
	if (after === before) return began;
	if (isPausedBetween(route, before, after)) return undefined;
	const span = at(distances, after) - at(distances, before);
	const fraction = span > 0 ? (target - at(distances, before)) / span : 0;
	return began + (arrived - began) * fraction;
}

/** Whether a pause opens any leg from point `before` to point `after`. */
function isPausedBetween(route: readonly EditPoint[], before: number, after: number): boolean {
	for (let index = before + 1; index <= after; index++) {
		if (at(route, index).startsSegment === true) return true;
	}
	return false;
}

// MARK: The two cuts

interface StartCut {
	/** The point the cut made, when it fell between two. */
	readonly made: EditPoint | null;
	readonly firstWhole: number;
}

interface EndCut {
	readonly lastWhole: number;
	readonly made: EditPoint | null;
}

/** Where the kept line begins (RouteTrim.swift:192-209). An end left alone keeps all it had. */
function startCut(
	route: readonly EditPoint[],
	distances: readonly number[],
	start: number,
	isCut: boolean
): StartCut {
	if (!isCut) return { made: null, firstWhole: 0 };
	// The first point past the cut: across a pause, the point after it.
	const upper = Math.min(firstPast(distances, start), route.length - 1);
	const lower = Math.max(upper - 1, 0);
	if (start - at(distances, lower) <= SNAP_METERS) return { made: null, firstWhole: lower };
	if (at(distances, upper) - start <= SNAP_METERS) return { made: null, firstWhole: upper };
	return { made: pointAt(start, lower, upper, route, distances), firstWhole: upper };
}

/** Where the kept line ends (RouteTrim.swift:213-231). */
function endCut(
	route: readonly EditPoint[],
	distances: readonly number[],
	end: number,
	isCut: boolean
): EndCut {
	if (!isCut) return { lastWhole: route.length - 1, made: null };
	// The first point at or past the cut: across a pause, the point before it.
	const upper = Math.min(firstAtOrPast(distances, end), route.length - 1);
	const lower = Math.max(upper - 1, 0);
	if (at(distances, upper) - end <= SNAP_METERS) return { lastWhole: upper, made: null };
	if (end - at(distances, lower) <= SNAP_METERS) return { lastWhole: lower, made: null };
	return { lastWhole: lower, made: pointAt(end, lower, upper, route, distances) };
}

/**
 * The spot `target` meters along the line on the leg from `lower` to
 * `upper`: its height and time read off the leg's ends, and whether the leg
 * was a guess off the point it arrives at (RouteTrim.swift:237-262).
 */
function pointAt(
	target: number,
	lower: number,
	upper: number,
	route: readonly EditPoint[],
	distances: readonly number[]
): EditPoint {
	const [from, to] = [at(route, lower), at(route, upper)];
	const length = at(distances, upper) - at(distances, lower);
	const fraction = length > 0 ? (target - at(distances, lower)) / length : 0;
	const coordinate = interpolate(from, to, fraction);
	const [low, high] = [from.elevation, to.elevation];
	const elevation =
		low !== undefined && high !== undefined && Number.isFinite(low) && Number.isFinite(high)
			? low + (high - low) * fraction
			: undefined;
	return plainPoint(
		{ ...coordinate, ...(elevation === undefined ? {} : { elevation }) },
		timeAt(target, lower, upper, route, distances),
		{ startsSegment: false, inferred: to.inferred === true }
	);
}

/** The first index whose distance `isPast` holds for, by bisection, or the count when none. */
function partition(distances: readonly number[], isPast: (distance: number) => boolean): number {
	let low = 0;
	let high = distances.length;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (isPast(at(distances, middle))) high = middle;
		else low = middle + 1;
	}
	return low;
}

/** The element at `index`, which the caller has checked is there. */
export function at<Element>(elements: readonly Element[], index: number): Element {
	return elements[index] as Element;
}
