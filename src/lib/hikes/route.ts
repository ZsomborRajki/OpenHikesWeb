//
// A hike's line, as the viewer draws and measures it: plain points, in the
// order they were walked or drawn. `share-document.ts` builds it once from
// the document a link carries.
//

import type { Coordinate } from '#lib/general/geodesy.ts';

/** One point of a hike's line. */
export interface RoutePoint extends Coordinate {
	/** Meters above sea level, when the line carries heights. */
	readonly elevation?: number;
	/** Seconds since the first point, when the line carries times. */
	readonly seconds?: number;
	/**
	 * The line does not continue from the point before this one: the hiker
	 * paused. No distance is measured across the gap and nothing is drawn
	 * across it, as in the iOS app.
	 */
	readonly startsSegment?: boolean;
}

/** Where a piece of a route lies in it: from `start` up to, and not including, `end`. */
export interface PieceRange {
	readonly start: number;
	readonly end: number;
}

/**
 * Where each of the route's pieces lies in it, in order: the iOS app's
 * `TrailRuns.pieces`. A pause on the first point starts nothing.
 */
export function routePieceRanges(route: readonly RoutePoint[]): PieceRange[] {
	const ranges: PieceRange[] = [];
	let start = 0;
	route.forEach((point, index) => {
		if (point.startsSegment === true && index > start) {
			ranges.push({ start, end: index });
			start = index;
		}
	});
	if (route.length > start) ranges.push({ start, end: route.length });
	return ranges;
}

/** The route cut into the pieces that are drawn and measured unbroken. */
export function routePieces(route: readonly RoutePoint[]): RoutePoint[][] {
	return routePieceRanges(route).map(({ start, end }) => route.slice(start, end));
}
