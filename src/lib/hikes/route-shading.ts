//
// What a hike's line is colored by, and the stretches that coloring draws:
// the iOS app's `RouteColoring` (OpenHikes/Map/RouteShading.swift).
//
// The map and the elevation chart draw the same stretches, measured once by
// whoever shows both: a stretch drawn red on the map is the red on the chart
// beneath it.
//

import { continuousLongitudes } from '#lib/general/geodesy.ts';
import type { RoutePoint } from './route.ts';
import { steepnessRuns } from './route-steepness.ts';
import type { ShadedRun } from './shaded-run.ts';

/**
 * What the line is colored by: how steep each stretch is, or nothing at all,
 * which the control calls “None”. The app's raw values.
 */
export type RouteColoring = 'elevation' | 'off';

/**
 * The stretches `route` is colored in by `coloring`, in route order, none
 * when it is colored by nothing or has nothing to color by. Drawn with
 * continuous longitudes, as the map draws the line they lie on.
 */
export function shadedRuns(route: readonly RoutePoint[], coloring: RouteColoring): ShadedRun[] {
	return coloring === 'elevation' ? steepnessRuns(continuousLongitudes(route)) : [];
}
