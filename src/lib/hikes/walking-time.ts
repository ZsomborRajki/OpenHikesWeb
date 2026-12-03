//
// How long a line takes on foot when nobody has walked it with a clock: DIN
// 33466, as the iOS app works it out (WalkingTimeEstimate.swift), so a line
// takes the same time on both.
//
// It is the rule the German, Austrian and Swiss Alpine clubs sign their paths
// with: 4 km an hour on the flat, 300 m an hour up and 500 m an hour down.
// The two times are not added, because a hiker climbing is also moving on:
// the longer counts in full and the shorter at half. It is the time a fit
// adult takes with no breaks, as the signposts say, and never a measurement.
//

/** On the flat, up and down, in meters an hour (WalkingTimeEstimate.swift:55-60). */
const FLAT_METERS_PER_HOUR = 4000;
const ASCENT_METERS_PER_HOUR = 300;
const DESCENT_METERS_PER_HOUR = 500;
const SECONDS_PER_HOUR = 3600;

/**
 * DIN 33466's walking time in seconds. A figure that is negative or no
 * number counts as nothing, so the time is never negative or `NaN`. With no
 * climb it is the flat pace, 4 km an hour.
 */
export function walkingTimeSeconds(
	distanceMeters: number,
	ascentMeters = 0,
	descentMeters = 0
): number {
	const horizontal = sanitized(distanceMeters) / FLAT_METERS_PER_HOUR;
	const vertical =
		sanitized(ascentMeters) / ASCENT_METERS_PER_HOUR +
		sanitized(descentMeters) / DESCENT_METERS_PER_HOUR;
	return (Math.max(horizontal, vertical) + Math.min(horizontal, vertical) / 2) * SECONDS_PER_HOUR;
}

function sanitized(value: number): number {
	return Number.isFinite(value) ? Math.max(0, value) : 0;
}
