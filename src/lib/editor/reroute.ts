//
// A stretch of a line drawn along another way: who is asked for it, and what
// comes back. The iOS app's `RouteReroute` (RouteReroute.swift): Edit Route
// asks the trail maker's own router, which answers a leg between two points
// over the trail graph, and a pull through a spot is two such legs, asked one
// after the other.
//
// The router never refuses: a leg it cannot route comes back straight. For
// a pull that is the answer, since the hiker said the line went through there.
// Follow Trails asks for mapped ground and nothing else, so it reads
// `isMapped`, and says when there is none. A leg straight because a region of
// the trail graph could not be read is no answer about the ground at all,
// and `isReached` says so: asking again may find the trail.
//

import type { Coordinate } from '#lib/general/geodesy.ts';
import type { TrailLegRouting } from '#lib/routing/trail-leg-router.ts';

/** What the editor asks of the trail maker's router: a leg, and to ask again where the squares failed. */
export type LegAsking = Pick<TrailLegRouting, 'route' | 'forgetFailures'>;

/** The way between two points of a line. */
export interface Way {
	readonly coordinates: readonly Coordinate[];
	/** Whether every leg of it follows mapped paths. */
	readonly isMapped: boolean;
	/** Whether the trail graph under every leg could be read: if not, asking again may map it. */
	readonly isReached: boolean;
}

/**
 * The way from `start` to `end`, through `via` where the hiker pulled the
 * line through a spot. `null` when the question was given up on through
 * `signal` (RouteReroute.swift:57-75).
 */
export async function wayBetween(
	router: Pick<TrailLegRouting, 'route'>,
	ends: { readonly start: Coordinate; readonly end: Coordinate; readonly via?: Coordinate },
	signal?: AbortSignal
): Promise<Way | null> {
	const spots = [ends.start, ...(ends.via === undefined ? [] : [ends.via]), ends.end];
	const coordinates: Coordinate[] = [];
	let isMapped = true;
	let isReached = true;
	for (let index = 0; index + 1 < spots.length; index++) {
		const [start, end] = [spots[index], spots[index + 1]] as [Coordinate, Coordinate];
		const leg = await router.route({ start, end }, signal);
		// A question given up on asks no next leg, whatever came back for this one.
		if (leg === null || signal?.aborted === true) return null;
		if (leg.snap.status !== 'snapped') isMapped = false;
		if (leg.snap.status === 'refused') isReached = false;
		// The spot two legs meet at is drawn once.
		coordinates.push(...(coordinates.length === 0 ? leg.coordinates : leg.coordinates.slice(1)));
	}
	return { coordinates, isMapped, isReached };
}
