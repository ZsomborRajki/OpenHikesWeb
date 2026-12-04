//
// The line Edit Route works on, measured once each time a step changes it:
// how far along each point is, its shape, its carried ends, and where a cut
// on it stands on the map, what the clock says there, and where a pointer on
// the map is along it. The iOS app's `RouteTrimLine` (RouteTrimLine.swift),
// less what only MapKit needs: the map draws the edited line itself.
//

import { interpolate, type Coordinate } from '#lib/general/geodesy.ts';
import { projectOntoSegment } from '#lib/routing/trail-graph-index.ts';
import { carriedEnds, type CarriedEnds } from './carried-ends.ts';
import type { EditPoint } from './edit-point.ts';
import { shapeOf, type RouteShape } from './route-shape.ts';
import {
	at,
	distancesAlong,
	firstAtOrPast,
	firstPast,
	timeAt,
	type CutHandle
} from './route-trim.ts';

export interface MeasuredLine {
	readonly route: readonly EditPoint[];
	readonly distances: readonly number[];
	readonly totalMeters: number;
	readonly shape: RouteShape | null;
	readonly carriedEnds: CarriedEnds;
}

/** How many meters nearer the pointer a spot has to be for each meter further along the line (RouteTrimLine.swift:325). */
const CONTINUITY_WEIGHT = 0.02;
/**
 * How much further from the pointer than the nearest pass another may be
 * and still count as the same ground: the few meters a phone's fixes put a
 * way back beside the way out, and about the width of the line as drawn at
 * the zoom a hike is edited at.
 */
const SAME_GROUND_METERS = 8;

/** `route`, measured. A route of fewer than two points is no line to edit. */
export function measuredLine(route: readonly EditPoint[]): MeasuredLine {
	const distances = distancesAlong(route);
	return {
		route,
		distances,
		totalMeters: distances.at(-1) ?? 0,
		shape: shapeOf(route),
		carriedEnds: carriedEnds(route, distances)
	};
}

/**
 * Where a line that begins `meters` along this one begins: across a pause,
 * the point after it. An end left alone is the line's own first point
 * (RouteTrimLine.swift:222-229).
 */
export function startSpot(line: MeasuredLine, meters: number, takingOffPause = false): Coordinate {
	if (!takingOffPause && meters <= 0) return coordinateOf(at(line.route, 0));
	return spotOn(line, bracket(line, meters, 'start'));
}

/** Where a line that ends `meters` along this one ends: across a pause, the point before it. */
export function endSpot(line: MeasuredLine, meters: number, takingOffPause = false): Coordinate {
	if (!takingOffPause && meters >= line.totalMeters) {
		return coordinateOf(at(line.route, line.route.length - 1));
	}
	return spotOn(line, bracket(line, meters, 'end'));
}

/**
 * The clock at a cut `meters` along the line, as the stamped points either
 * side of it read; an end left alone has its own point's (RouteTrimLine.swift:244-251).
 */
export function timeAtCut(
	line: MeasuredLine,
	handle: CutHandle,
	meters: number,
	takingOffPause = false
): number | undefined {
	const { route, distances, totalMeters } = line;
	const isLeftAlone = !takingOffPause && (handle === 'start' ? meters <= 0 : meters >= totalMeters);
	if (isLeftAlone) return at(route, handle === 'start' ? 0 : route.length - 1).seconds;
	const { lower, upper, fraction } = bracket(line, meters, handle);
	const lowerMeters = at(distances, lower);
	const target = lowerMeters + (at(distances, upper) - lowerMeters) * fraction;
	return timeAt(target, lower, upper, route, distances);
}

/**
 * How far along the line the spot nearest `coordinate` is, where a handle
 * that stood `anchor` along it was let go; of passes over the same ground,
 * one further along from it has to be nearer the pointer to win. That keeps
 * a handle on its own leg of an out-and-back (RouteTrimLine.swift:296-325).
 * A paused leg is no place on the line.
 *
 * The app looks only within a kilometer of the handle, because its drag
 * moves the handle with every movement of the finger, and there the weight
 * alone keeps the handle on its own pass. A drag here is reported once,
 * where it was let go, which may be anywhere along the line, so the whole
 * line is looked at, and a handle let go on a leg of its own, apart from
 * every other, is put there however far along it is: the weight only
 * chooses between the passes as near the pointer as the nearest
 * (`SAME_GROUND_METERS`).
 */
export function nearestMeters(
	line: MeasuredLine,
	coordinate: Coordinate,
	anchor: number
): number | null {
	const hits: { readonly along: number; readonly offRouteMeters: number }[] = [];
	let nearest = Infinity;
	for (let index = 0; index < line.route.length - 1; index++) {
		const meters = metersOnLeg(line, index, coordinate);
		if (meters === null) continue;
		hits.push(meters);
		nearest = Math.min(nearest, meters.offRouteMeters);
	}
	let best: { readonly cost: number; readonly meters: number } | null = null;
	for (const { along, offRouteMeters } of hits) {
		if (offRouteMeters > nearest + SAME_GROUND_METERS) continue;
		const cost = offRouteMeters + CONTINUITY_WEIGHT * Math.abs(along - anchor);
		if (cost < (best?.cost ?? Infinity)) best = { cost, meters: along };
	}
	return best?.meters ?? null;
}

/**
 * How far along the line the spot nearest `coordinate` is, anywhere on it,
 * when that spot is within `reachMeters`: where a pointer took hold of the
 * line. Of two passes over the same ground, the first (RouteTrimLine.swift:330-345).
 */
export function metersAt(
	line: MeasuredLine,
	coordinate: Coordinate,
	reachMeters: number
): number | null {
	let best: { readonly off: number; readonly meters: number } | null = null;
	for (let index = 0; index < line.route.length - 1; index++) {
		const meters = metersOnLeg(line, index, coordinate);
		if (meters === null || !(meters.offRouteMeters < (best?.off ?? reachMeters))) continue;
		best = { off: meters.offRouteMeters, meters: meters.along };
	}
	return best?.meters ?? null;
}

/** Where `coordinate` lands on the leg from point `index`, or `null` for a paused leg. */
function metersOnLeg(
	{ route, distances }: MeasuredLine,
	index: number,
	coordinate: Coordinate
): { readonly along: number; readonly offRouteMeters: number } | null {
	const length = at(distances, index + 1) - at(distances, index);
	if (!(length > 0)) return null;
	const { fraction, offRouteMeters } = projectOntoSegment(
		coordinate,
		at(route, index),
		at(route, index + 1)
	);
	return { along: at(distances, index) + fraction * length, offRouteMeters };
}

interface Bracket {
	readonly lower: number;
	readonly upper: number;
	readonly fraction: number;
}

/** The leg a cut falls on: of the points at one distance, a start takes the last and an end the first. */
function bracket({ distances }: MeasuredLine, meters: number, handle: CutHandle): Bracket {
	const past = handle === 'start' ? firstPast(distances, meters) : firstAtOrPast(distances, meters);
	const upper = Math.min(past, distances.length - 1);
	const lower = Math.max(upper - 1, 0);
	const length = at(distances, upper) - at(distances, lower);
	const fraction =
		length > 0 ? Math.min(Math.max((meters - at(distances, lower)) / length, 0), 1) : 0;
	return { lower, upper, fraction };
}

function spotOn({ route }: MeasuredLine, { lower, upper, fraction }: Bracket): Coordinate {
	return interpolate(at(route, lower), at(route, upper), fraction);
}

function coordinateOf({ latitude, longitude }: Coordinate): Coordinate {
	return { latitude, longitude };
}
