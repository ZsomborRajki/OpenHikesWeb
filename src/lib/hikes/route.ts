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

/** The route cut into the pieces that are drawn and measured unbroken. */
export function routePieces(route: readonly RoutePoint[]): RoutePoint[][] {
	const pieces: RoutePoint[][] = [];
	let piece: RoutePoint[] = [];
	for (const point of route) {
		if (point.startsSegment === true && piece.length > 0) {
			pieces.push(piece);
			piece = [];
		}
		piece.push(point);
	}
	if (piece.length > 0) pieces.push(piece);
	return pieces;
}
