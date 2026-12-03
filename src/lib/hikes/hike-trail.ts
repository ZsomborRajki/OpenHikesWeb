//
// What OpenStreetMap says of a shared hike's line: what it runs on, its SAC
// difficulty grades, and where each grade runs, measured over the trail graph
// around it as the iOS app measures a hike of its own (HikeTrailAnalysis.swift).
// The document carries none of it, so the page measures it.
//
// Quiet, as the app is: what cannot be measured is no answer, and whatever
// would show it stays hidden. Unlike the app, which goes on with the regions
// it could read, a graph with a region missing is no answer here either. The
// trails of the missing ground would read as no trail, a wrong figure rather
// than a missing one, and where the app asks Overpass, the page has nothing
// to ask.
//

import type { Coordinate } from '#lib/general/geodesy.ts';
import { analyzeTrail, type TrailAnalysis } from '#lib/routing/trail-breakdown.ts';
import type { TrailGraphLoad } from '#lib/routing/trail-graph-loader.ts';
import type { RoutePoint } from './route.ts';

/** Reads the trail graph around a line: `loadTrailGraph`, with the app's squares. */
export type TrailGraphReader = (
	coordinates: readonly Coordinate[],
	signal?: AbortSignal
) => Promise<TrailGraphLoad>;

/**
 * Where the measurement of a hike's trail stands:
 * - `measuring`: the squares around it are on their way.
 * - `measured`: what OpenStreetMap says of it, which may be that it has no
 *   trail at all.
 * - `unavailable`: no answer, and nothing to show for it.
 */
export type TrailMeasurement =
	| { readonly status: 'measuring' }
	| { readonly status: 'measured'; readonly analysis: TrailAnalysis }
	| { readonly status: 'unavailable' };

/** The trail under `route`, or `null` when the graph around it could not be read whole. */
export async function measureTrail(
	route: readonly RoutePoint[],
	read: TrailGraphReader,
	signal?: AbortSignal
): Promise<TrailAnalysis | null> {
	const load = await read(route, signal);
	if (load.status !== 'loaded' || !load.complete) return null;
	return analyzeTrail(route, load.graph);
}
