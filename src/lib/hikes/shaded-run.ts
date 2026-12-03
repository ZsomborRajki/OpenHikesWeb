import type { ShadedStretch } from '#lib/map/map-surface.ts';

/**
 * A stretch of a hike's line in one step of the route scale, and where along
 * the route it runs: the iOS app's `RouteShading.Stretch`. The map draws it
 * by its coordinates, and the elevation chart by its meters, which are the
 * chart's axis, so the two color the same ground.
 */
export interface ShadedRun extends ShadedStretch {
	/** How far along the route it starts, a paused leg counting nothing. */
	readonly startMeters: number;
	/** How far along the route it ends. The next run, if it joins, starts here. */
	readonly endMeters: number;
}
