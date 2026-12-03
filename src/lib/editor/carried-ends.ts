//
// The ends of a line the hiker did not walk: the drive home a recording was
// left running through, and the drive to the trailhead it was started
// before. What Edit Route offers to take off in one tap, under "Not on
// Foot", as the iOS app finds them (RouteCarriedEnds.swift).
//
// A leg was carried when it was covered faster than anyone walks, which
// needs its two points' times, or when it is a pause whose two ends are a
// kilometer apart: a recording left paused while it was driven. The app also
// reads the motion Core Motion tagged each fix with, which the share
// document leaves out, so that rule never fires here.
//
// Only the ends, and only a real stretch: an end counts once 500 m of it were
// carried, which a spike in a fix's position never adds up to, and it runs
// back to the first carried leg with no more than 200 m on foot at a time
// after it. A line with next to nothing walked between its ends, a bicycle
// ride, has none.
//

import { distanceMeters } from '#lib/general/geodesy.ts';
import type { EditPoint } from './edit-point.ts';
import { at, type Stretch } from './route-trim.ts';

/** One carried end. */
interface CarriedStretch {
	/** The part of the line it takes up, in meters along it. */
	readonly stretch: Stretch;
	/** How far the hiker was carried over it: more than its length where a pause moved. */
	readonly carriedMeters: number;
}

export interface CarriedEnds {
	readonly leading: CarriedStretch | null;
	readonly trailing: CarriedStretch | null;
}

export const NO_CARRIED_ENDS: CarriedEnds = { leading: null, trailing: null };

/** The thresholds, the app's first guesses (RouteCarriedEnds.swift:59-69). */
const CARRIED_METERS_PER_SECOND = 6;
const MINIMUM_CARRIED_METERS = 500;
const MAXIMUM_FOOT_GAP_METERS = 200;
const PAUSE_JUMP_METERS = 1000;
/** How much has to be left between the two ends for them to be ends of a walk. */
const MINIMUM_WALK_METERS = 300;

interface Leg {
	/** Its length on the line's own axis: nothing for a pause. */
	readonly meters: number;
	/** How far it carried the hiker, or `null` for a leg walked. */
	readonly carriedMeters: number | null;
}

interface Run {
	/** How many legs it takes up, counted from the end it was read from. */
	readonly legCount: number;
	readonly carriedMeters: number;
}

/**
 * The carried ends of `route` (RouteCarriedEnds.swift:94-116).
 *
 * @param distances `distancesAlong(route)`.
 */
export function carriedEnds(
	route: readonly EditPoint[],
	distances: readonly number[]
): CarriedEnds {
	const total = distances.at(-1);
	if (route.length < 2 || distances.length !== route.length || total === undefined) {
		return NO_CARRIED_ENDS;
	}
	const legs = route
		.slice(1)
		.map((point, index) =>
			legTo(at(route, index), point, at(distances, index + 1) - at(distances, index))
		);
	const closing = carriedRun(legs.toReversed());
	const opening = carriedRun(legs);
	if (opening === null && closing === null) return NO_CARRIED_ENDS;
	const ends: CarriedEnds = {
		leading:
			opening === null
				? null
				: {
						stretch: { from: 0, to: at(distances, opening.legCount) },
						carriedMeters: opening.carriedMeters
					},
		trailing:
			closing === null
				? null
				: {
						stretch: { from: at(distances, legs.length - closing.legCount), to: total },
						carriedMeters: closing.carriedMeters
					}
	};
	const walked = walkedStretch(ends, total);
	return walked.to - walked.from >= MINIMUM_WALK_METERS ? ends : NO_CARRIED_ENDS;
}

/** What is left of a line `total` meters long with both ends taken off. */
function walkedStretch({ leading, trailing }: CarriedEnds, total: number): Stretch {
	const from = leading?.stretch.to ?? 0;
	const to = trailing?.stretch.from ?? total;
	return { from, to: Math.max(from, to) };
}

/** The leg from `previous` to `point`, `meters` long on the line (RouteCarriedEnds.swift:126-148). */
function legTo(previous: EditPoint, point: EditPoint, meters: number): Leg {
	if (point.startsSegment === true) {
		const jump = distanceMeters(previous, point);
		return { meters, carriedMeters: jump >= PAUSE_JUMP_METERS ? jump : null };
	}
	const [began, arrived] = [previous.seconds, point.seconds];
	const seconds = began === undefined || arrived === undefined ? 0 : arrived - began;
	const isFast = seconds > 0 && meters / seconds >= CARRIED_METERS_PER_SECOND;
	return { meters, carriedMeters: isFast ? meters : null };
}

/**
 * The carried run `legs` open with: as far as the last carried leg that no
 * more than a short walk separates from the one before it
 * (RouteCarriedEnds.swift:158-172).
 */
function carriedRun(legs: readonly Leg[]): Run | null {
	let run: Run = { legCount: 0, carriedMeters: 0 };
	let footGap = 0;
	for (const [index, leg] of legs.entries()) {
		if (leg.carriedMeters !== null) {
			run = { legCount: index + 1, carriedMeters: run.carriedMeters + leg.carriedMeters };
			footGap = 0;
		} else {
			footGap += leg.meters;
			if (footGap > MAXIMUM_FOOT_GAP_METERS) break;
		}
	}
	return run.carriedMeters >= MINIMUM_CARRIED_METERS ? run : null;
}
