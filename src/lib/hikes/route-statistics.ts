//
// The length of the actual line, for a document without a distance and
// for measurements along the route, including the elevation profile.
//

import { distanceMeters } from '#lib/general/geodesy.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import type { RoutePoint } from './route.ts';

/** The length of the line, giving the gap before a new segment none. */
export function routeLengthMeters(route: readonly RoutePoint[]): number {
	let length = 0;
	for (const [previous, point] of adjacentPairs(route)) {
		length += legMeters(previous, point);
	}
	return length;
}

/** The distance `point` adds to the route after `previous`. */
export function legMeters(previous: RoutePoint, point: RoutePoint): number {
	return point.startsSegment === true ? 0 : distanceMeters(previous, point);
}
