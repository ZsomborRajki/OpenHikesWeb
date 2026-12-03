//
// What Edit Route does to a line beyond cutting its ends, as the iOS app
// does it (RouteStep.swift): a stretch drawn along another way, straightened
// or taken out, and the whole line turned round, begun somewhere else,
// closed or doubled back.
//
// STEPS, IN THE ORDER THEY WERE MADE
//
// The edited line is derived, never patched: the line the editor opened,
// then each step in turn, then the two cuts. A step is undone by leaving it
// out. A step says where it works in meters along the line as it stood when
// it was made, which is the line every step before it left: so the steps
// are a list, and a cut placed before a step is made is kept as a step of
// its own (`trim`).
//
// A GUESS SAYS IT IS ONE
//
// Ground nobody recorded the hiker walking is marked inferred and carries no
// time: a stretch drawn along another way or straightened, the way a loop is
// closed, the way back of an out and back. The points either side keep
// theirs. A line turned round or begun somewhere else keeps its ground and
// loses its clock, because times that run backwards are nobody's.
//
// A PAUSE AT THE EDGE OF A STRETCH belongs to the line on that side of it,
// never to the stretch, so the ride a recording was paused through is never
// drawn as walked ground. A pause a new way draws over stays with the line
// as a pause of the same length where the stretch begins, so the time
// walked is what it was.
//
// A STEP THAT CHANGES NOTHING
//
// A step that does not fit the line leaves it as it was: its distances lie
// outside it, it would leave less than a line, or a line whose ends already
// meet is asked to come back again. So does one that would grow the line
// past twice its points and the paths the steps may carry.
//

import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import {
	isSameFix,
	isSameLine,
	isSameSpot,
	legOf,
	plainPoint,
	withLeg,
	withoutTime,
	type EditPoint
} from './edit-point.ts';
import { CLOSING_TOLERANCE_METERS } from './route-shape.ts';
import {
	at,
	distancesAlong,
	firstAtOrPast,
	recordedSeconds,
	SNAP_METERS,
	trimmed,
	type EndPauses,
	type Stretch
} from './route-trim.ts';

/** Ground a step draws that the line did not have: latitude and longitude, to a millionth of a degree. */
export type RoutePath = readonly Coordinate[];

/** One change to a line: see the file header (RouteStep.swift:411-426). */
export type RouteStep =
	/** Both ends joined: the path from the line's end back to its start. */
	| { readonly kind: 'closeLoop'; readonly path: RoutePath }
	/** The line, and then the same way back. */
	| { readonly kind: 'outAndBack' }
	/** The stretch taken out, as a pause is: no distance, and no trail. */
	| { readonly kind: 'pause'; readonly stretch: Stretch }
	/** The stretch drawn along `path` instead. */
	| { readonly kind: 'replace'; readonly stretch: Stretch; readonly path: RoutePath }
	/** The line the other way round. */
	| { readonly kind: 'reverse' }
	/** A loop begun this far along it instead. */
	| { readonly kind: 'startAt'; readonly meters: number }
	/** The two cuts placed when the next step was made. */
	| { readonly kind: 'trim'; readonly stretch: Stretch; readonly endPauses: EndPauses };

/** The line with its steps applied. */
export interface AppliedSteps {
	readonly route: readonly EditPoint[];
	/** Whether the last step changed the line: one that did not is no step to make. */
	readonly lastStepChangedLine: boolean;
}

/** How many points the paths of one line's steps may carry between them (RouteStep.swift:162). */
export const MAXIMUM_PATH_COORDINATES = 6000;
/** A path's precision, a millionth of a degree: about a decimeter (RouteStep.swift:389). */
const PATH_PRECISION = 1_000_000;

/** `coordinates` as a step keeps them: rounded to a millionth of a degree. */
export function routePath(coordinates: readonly Coordinate[]): RoutePath {
	return coordinates.map(({ latitude, longitude }) => ({
		latitude: Math.round(latitude * PATH_PRECISION) / PATH_PRECISION,
		longitude: Math.round(longitude * PATH_PRECISION) / PATH_PRECISION
	}));
}

/** How many points of their own `steps` carry. */
export function pathCoordinateCount(steps: readonly RouteStep[]): number {
	return steps.reduce(
		(count, step) =>
			count + (step.kind === 'closeLoop' || step.kind === 'replace' ? step.path.length : 0),
		0
	);
}

/** The most points steps may leave a line of `count` points with: doubled back once, and every path (RouteStep.swift:193-195). */
export function maximumPoints(count: number): number {
	return count * 2 + MAXIMUM_PATH_COORDINATES;
}

/** `line` with every step applied, in order (RouteStep.swift:198-240). */
export function applyingSteps(
	steps: readonly RouteStep[],
	line: readonly EditPoint[]
): AppliedSteps {
	let route = line;
	let lastStepChangedLine = false;
	const limit = maximumPoints(line.length);
	for (const step of steps) {
		const after = applyingStep(step, route);
		lastStepChangedLine = !isSameLine(after, route) && after.length <= limit;
		if (lastStepChangedLine) route = after;
	}
	return { route, lastStepChangedLine };
}

/**
 * `line` with one step applied. A step that does not fit it leaves the line
 * as it was: a step must never be what loses a hike its line.
 */
export function applyingStep(step: RouteStep, line: readonly EditPoint[]): readonly EditPoint[] {
	if (line.length <= 1) return line;
	const result = changed(step, line);
	return result.length > 1 && routeLengthMeters(result) > 0 ? result : line;
}

function changed(step: RouteStep, line: readonly EditPoint[]): readonly EditPoint[] {
	switch (step.kind) {
		case 'closeLoop':
			return closed(line, step.path);
		case 'outAndBack':
			return endsMeet(line) ? line : [...line, ...returning(line).slice(1)];
		case 'pause':
			return paused(line, step.stretch);
		case 'replace':
			return replaced(line, step.stretch, step.path);
		case 'reverse':
			return turned(line).map(withoutTime);
		case 'startAt':
			return rotated(line, step.meters);
		case 'trim':
			return trimmed(line, distancesAlong(line), step.stretch, step.endPauses);
	}
}

/** Whether a line's two ends meet, near enough to have come back (RouteStep.swift:674-682). */
export function endsMeet(line: readonly Coordinate[]): boolean {
	const [first, last] = [line[0], line.at(-1)];
	return first !== undefined && last !== undefined && endsMeetAt(first, last);
}

/** Whether a line from `start` to `end` has come back. */
export function endsMeetAt(start: Coordinate, end: Coordinate): boolean {
	return distanceMeters(start, end) <= CLOSING_TOLERANCE_METERS;
}

// MARK: A stretch

/** The line either side of a stretch. */
interface Sides {
	/** Up to where the stretch begins: the line's first point alone where it reaches the start. */
	readonly head: readonly EditPoint[];
	/** On from where it ends: the line's last point alone where it reaches the end. */
	readonly tail: readonly EditPoint[];
	readonly reachesStart: boolean;
	readonly reachesEnd: boolean;
}

/** The line either side of `stretch`, a pause at either edge kept on its side (RouteStep.swift:589-617). */
function sides(line: readonly EditPoint[], { from, to }: Stretch): Sides | null {
	const distances = distancesAlong(line);
	const total = at(distances, distances.length - 1);
	const lower = Math.max(from, 0);
	const upper = Math.min(to, total);
	if (!(upper > lower)) return null;
	const head = lower > 0 ? trimmed(line, distances, { from: 0, to: lower }) : [at(line, 0)];
	const tail =
		upper < total
			? trimmed(line, distances, { from: upper, to: total })
			: [at(line, line.length - 1)];
	const [ends, begins] = [head.at(-1), tail[0]];
	if (ends === undefined || begins === undefined) return null;
	const before = headWithPauses(head, indexOf(ends, lower, line, distances), line);
	const after = tailWithPauses(tail, indexOf(begins, upper, line, distances), line);
	if (before.index !== null && after.index !== null && before.index >= after.index) return null;
	return {
		head: before.side,
		tail: after.side,
		reachesStart: lower <= 0,
		reachesEnd: upper >= total
	};
}

/** One side of a stretch, and where its edge stands in the line, if on a point of it. */
interface Side {
	readonly side: readonly EditPoint[];
	readonly index: number | null;
}

/** `head`, with any pause right after its edge, at `index` in `line`, kept on its side. */
function headWithPauses(
	head: readonly EditPoint[],
	index: number | null,
	line: readonly EditPoint[]
): Side {
	if (index === null) return { side: head, index };
	let next = index + 1;
	while (next < line.length && at(line, next).startsSegment === true) next++;
	return { side: [...head, ...line.slice(index + 1, next)], index: next - 1 };
}

/** `tail`, beginning where the walk stopped before a pause on its edge, at `index` in `line`. */
function tailWithPauses(
	tail: readonly EditPoint[],
	index: number | null,
	line: readonly EditPoint[]
): Side {
	if (index === null || at(line, index).startsSegment !== true) return { side: tail, index };
	let stopped = index - 1;
	while (stopped > 0 && at(line, stopped).startsSegment === true) stopped--;
	// The point the walk took up again on, as it was: the cut said it began a line.
	return { side: [...line.slice(stopped, index + 1), ...tail.slice(1)], index: stopped };
}

/** Where `point`, the point a cut `meters` along `line` ended or began on, is in it: `null` for a point the cut made. */
function indexOf(
	point: EditPoint,
	meters: number,
	line: readonly EditPoint[],
	distances: readonly number[]
): number | null {
	for (
		let index = firstAtOrPast(distances, meters - SNAP_METERS);
		index < line.length && at(distances, index) <= meters + SNAP_METERS;
		index++
	) {
		if (isSameFix(at(line, index), point)) return index;
	}
	return null;
}

/** The stretch drawn along `path` (RouteStep.swift:635-653). */
function replaced(
	line: readonly EditPoint[],
	stretch: Stretch,
	path: RoutePath
): readonly EditPoint[] {
	const found = sides(line, stretch);
	if (found === null) return line;
	const { head } = found;
	// The leg arriving where the line takes up again is the last of the guess.
	const tail = [
		withLeg(at(found.tail, 0), { startsSegment: false, inferred: true }),
		...found.tail.slice(1)
	];
	const way = between(pathPoints(path), head.at(-1), tail[0]);
	const drawn = [...head, ...way, ...tail];
	// The time the stretch stood paused, which its new ground has no pause to leave out.
	const pausedSeconds = recordedSeconds(drawn) - recordedSeconds(line);
	const stop = pausedSeconds > 0 ? pauseAfter(head, pausedSeconds) : null;
	return stop === null ? drawn : [...head, stop, ...way, ...tail];
}

/**
 * A pause of `seconds` on the spot where `head` ends: a leg of no length
 * from its last point, timed that long after the last time `head` has.
 */
function pauseAfter(head: readonly EditPoint[], seconds: number): EditPoint | null {
	const spot = head.at(-1);
	const began = head.findLast((point) => point.seconds !== undefined)?.seconds;
	if (spot === undefined || began === undefined) return null;
	return plainPoint(spot, began + seconds, { startsSegment: true, inferred: false });
}

/** The stretch taken out (RouteStep.swift:684-698). One that reaches an end is a cut. */
function paused(line: readonly EditPoint[], stretch: Stretch): readonly EditPoint[] {
	const found = sides(line, stretch);
	if (found === null) return line;
	const { head, tail, reachesStart, reachesEnd } = found;
	const rest = tail.slice(1);
	if (reachesStart)
		return [withLeg(at(tail, 0), { startsSegment: false, inferred: false }), ...rest];
	if (reachesEnd) return head;
	return [...head, withLeg(at(tail, 0), { startsSegment: true, inferred: false }), ...rest];
}

/** A path as points of a line: guesses, with no height and no time. */
function pathPoints(path: RoutePath): EditPoint[] {
	return path.map((coordinate) =>
		plainPoint(coordinate, undefined, { startsSegment: false, inferred: true })
	);
}

/** A path's points without those that are the line's own either side of it (RouteStep.swift:702-711). */
function between(
	points: readonly EditPoint[],
	first: Coordinate | undefined,
	last: Coordinate | undefined
): readonly EditPoint[] {
	let kept = points;
	const start = kept[0];
	if (first !== undefined && start !== undefined && isSameSpot(first, start)) kept = kept.slice(1);
	const end = kept.at(-1);
	if (last !== undefined && end !== undefined && isSameSpot(last, end)) kept = kept.slice(0, -1);
	return kept;
}

// MARK: The whole line

/**
 * The line the other way round. What a point says of the leg arriving at it
 * goes to the point at that leg's other end, where it arrives now
 * (RouteStep.swift:722-730).
 */
function turned(line: readonly EditPoint[]): EditPoint[] {
	const last = line.length - 1;
	return line.map((_, index) => {
		const point = at(line, last - index);
		const leg =
			index === 0 ? { startsSegment: false, inferred: false } : legOf(at(line, last - index + 1));
		return withLeg(point, leg);
	});
}

/** The way back along `line`, which nobody recorded (RouteStep.swift:741-748). */
function returning(line: readonly EditPoint[]): EditPoint[] {
	return turned(line).map((point, index) => {
		const back = withoutTime(point);
		// A pause on the way out is a pause on the way back.
		return index > 0 && back.startsSegment !== true
			? withLeg(back, { startsSegment: false, inferred: true })
			: back;
	});
}

/** The line closed along `path` (RouteStep.swift:750-755). */
function closed(line: readonly EditPoint[], path: RoutePath): readonly EditPoint[] {
	const [first, last] = [at(line, 0), at(line, line.length - 1)];
	if (isSameSpot(first, last)) return line;
	const home = plainPoint(first, undefined, { startsSegment: false, inferred: true });
	return [...line, ...between(pathPoints(path), last, home), home];
}

/** The loop begun `meters` along it (RouteStep.swift:757-772). */
function rotated(line: readonly EditPoint[], meters: number): readonly EditPoint[] {
	const distances = distancesAlong(line);
	const total = at(distances, distances.length - 1);
	if (!(meters > 0 && meters < total)) return line;
	const onward = trimmed(line, distances, { from: meters, to: total });
	const round = trimmed(line, distances, { from: 0, to: meters });
	const [seam, begun] = [onward.at(-1), round[0]];
	if (seam === undefined || begun === undefined) return line;
	const rest = round.slice(1);
	// The gap a loop leaves between its ends is ground nobody recorded, now in the middle of the line.
	const joined = isSameSpot(seam, begun)
		? rest
		: [withLeg(begun, { startsSegment: false, inferred: true }), ...rest];
	return [...onward, ...joined].map(withoutTime);
}
