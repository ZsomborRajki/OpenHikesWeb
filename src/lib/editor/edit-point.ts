//
// A point of the line the editor works on: a point of a hike's line, and
// whether the leg arriving at it is a guess. The iOS app's `RouteCoordinate`
// with its `provenance` (HikeSupportingTypes.swift:145-253), which the share
// document leaves out: here it is the editor's own, set by the steps that
// draw ground nobody recorded (`route-steps.ts`), and never sent anywhere.
//
// Both flags describe the leg arriving at the point, as the app's do: a
// pause (`startsSegment`) and a guess (`inferred`). A point is written with
// each flag only when it is set, so two points that say the same are the
// same however they were made.
//

import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import type { RoutePoint } from '#lib/hikes/route.ts';

export interface EditPoint extends RoutePoint {
	/** The leg arriving here was drawn by the editor, not recorded: a guess (RouteProvenance.inferred). */
	readonly inferred?: boolean;
}

/** What a point says of the leg arriving at it. */
export interface Leg {
	readonly startsSegment: boolean;
	readonly inferred: boolean;
}

/** Two points of a line closer than this are one spot (RouteAssembly.swift:188). */
const JOIN_METERS = 0.05;

/** `point` saying `leg` of the leg arriving at it, and nothing else changed. */
export function withLeg(point: EditPoint, leg: Leg): EditPoint {
	return plainPoint(point, point.seconds, leg);
}

/** `point` with no time. */
export function withoutTime(point: EditPoint): EditPoint {
	return plainPoint(point, undefined, legOf(point));
}

/** `point` at `seconds`, or with no time for none. */
export function withTime(point: EditPoint, seconds: number | undefined): EditPoint {
	return plainPoint(point, seconds, legOf(point));
}

/** What `point` says of the leg arriving at it. */
export function legOf(point: EditPoint): Leg {
	return { startsSegment: point.startsSegment === true, inferred: point.inferred === true };
}

/** A point with the fields given, each written only when it says something. */
export function plainPoint(
	{ latitude, longitude, elevation }: Coordinate & { readonly elevation?: number },
	seconds: number | undefined,
	{ startsSegment, inferred }: Leg
): EditPoint {
	return {
		latitude,
		longitude,
		...(elevation === undefined ? {} : { elevation }),
		...(seconds === undefined ? {} : { seconds }),
		...(startsSegment ? { startsSegment } : {}),
		...(inferred ? { inferred } : {})
	};
}

/** Whether two points say the same: where, how high, when, and what of the leg to them. */
function isSamePoint(one: EditPoint, other: EditPoint): boolean {
	return (
		isSameFix(one, other) &&
		one.elevation === other.elevation &&
		(one.startsSegment === true) === (other.startsSegment === true) &&
		(one.inferred === true) === (other.inferred === true)
	);
}

/** Whether two points are one fix: where and when (RouteStep.swift:551-553). */
export function isSameFix(one: EditPoint, other: EditPoint): boolean {
	return (
		one.latitude === other.latitude &&
		one.longitude === other.longitude &&
		one.seconds === other.seconds
	);
}

/** Whether two lines are the same, point by point. */
export function isSameLine(one: readonly EditPoint[], other: readonly EditPoint[]): boolean {
	if (one === other) return true;
	if (one.length !== other.length) return false;
	for (let index = 0; index < one.length; index++) {
		const [mine, theirs] = [one[index], other[index]];
		if (mine === undefined || theirs === undefined || !isSamePoint(mine, theirs)) return false;
	}
	return true;
}

/** Whether two places are near enough to be one (RouteStep.swift:713-715). */
export function isSameSpot(one: Coordinate, other: Coordinate): boolean {
	return distanceMeters(one, other) <= JOIN_METERS;
}
