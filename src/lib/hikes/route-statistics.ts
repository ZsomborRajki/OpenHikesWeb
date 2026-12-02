//
// The one figure the viewer works out for itself. Every other figure a hike
// shows is the iOS app's own, carried in the document, so the two never
// disagree; the length is measured here only for a document that left it out,
// and for the elevation profile, which needs a distance at every point.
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
