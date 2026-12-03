//
// The points a leg's trail graph has to cover, as the iOS app names them
// (TrailGraphCorridor.swift, TrailLegRouter.swift:300-307): the leg's two
// ends, and enough of the straight line between them that a long leg cannot
// step over a whole region without landing in it.
//
// The graph is read only in the regions those points fall in, so a route
// cannot leave them: a detour into a region the straight line misses is no
// path, in the app as here.
//

import { distanceMeters, interpolate, type Coordinate } from '#lib/general/geodesy.ts';

/**
 * How far apart the samples are (TrailGraphCorridor.swift:30): half a region
 * of zoom 12 up to 60° north, and well inside one past the Arctic Circle.
 */
const SAMPLING_INTERVAL_METERS = 2000;
/** The most samples one leg adds (TrailGraphCorridor.swift:37). */
const MAXIMUM_SAMPLES = 32;

/** The leg from `start` to `end`'s corridor: its start, the samples between, and its end. */
export function legCorridor(start: Coordinate, end: Coordinate): Coordinate[] {
	return [start, ...corridorSamples(start, end), end];
}

/**
 * Points evenly along the straight line between `start` and `end`, the ends
 * left out: none for a line of 2 km or less, then one per 2 km, at most 32
 * (TrailGraphCorridor.swift:61-79).
 */
export function corridorSamples(start: Coordinate, end: Coordinate): Coordinate[] {
	const distance = distanceMeters(start, end);
	if (!(distance > SAMPLING_INTERVAL_METERS)) return [];
	const steps = Math.min(MAXIMUM_SAMPLES, Math.floor(distance / SAMPLING_INTERVAL_METERS));
	return Array.from({ length: steps }, (_, index) =>
		interpolate(start, end, (index + 1) / (steps + 1))
	);
}
