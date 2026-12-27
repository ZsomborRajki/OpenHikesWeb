//
// One leg of a drawn trail, and what became of asking it to follow a path,
// as the iOS app keeps it (TrailLeg.swift, TrailLegMemo.swift,
// TrailLegChoice.swift).
//
// A straight leg can mean four things: the hiker turned Follow Paths off, an
// answer has not come, no path joins its ends, or a region could not be read.
// Only the last is worth asking again, and only the hiker's own choice is
// nothing to warn about, so the state is never a yes or no. Every state draws
// a line, has a length and counts towards the total: nothing here stops a
// trail being drawn, downloaded or walked.
//
// A leg is known by its two ends, compared exactly, not by its stops: what
// path runs between two places does not change when the stops either side
// are renumbered, so a reorder, an insert or a delete keeps most legs as they
// were.
//

import { projectOntoSegment } from '#lib/routing/trail-graph-index.ts';
import { pathLengthMeters, distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import {
	legKey,
	SNAP_RADIUS_METERS,
	type LegGap,
	type LegPath,
	type LegRoute,
	type SettledSnap,
	type TrailLegEnds
} from '#lib/routing/trail-leg-router.ts';

/**
 * What a leg is now:
 * - `freehand`: straight, because Follow Paths is off, or nothing asked yet.
 * - `routing`: asked about, and waiting. Drawn dashed.
 * - and a router's answer: `snapped`, `unmapped` or `refused`.
 */
export type LegSnap =
	| { readonly status: 'drawn' }
	| { readonly status: 'freehand' }
	| { readonly status: 'routing' }
	| SettledSnap;

/**
 * What a leg has to say, worst first: a region could not be read, which
 * Try Again can change; no path, for either reason; or a path being found.
 */
export type LegNotice = 'drawn' | 'unavailable' | LegGap | 'routing';

export type Drawing = 'path' | 'unchecked' | 'loose' | 'unavailable';
export interface TrailLeg {
	readonly drawing?: Drawing;
	/** Restores the exact shape if the inserted stop leaves again. */
	readonly splitFrom?: TrailLeg;
	/** The id of the stop it arrives at. */
	readonly id: string;
	readonly ends: TrailLegEnds;
	/** `legKey(ends)`, which a leg is looked up by. */
	readonly key: string;
	/** The shape drawn, both ends included: never fewer than two points. */
	readonly coordinates: readonly Coordinate[];
	/** Measured along `coordinates`, so every figure is the length of the line on the map. */
	readonly distanceMeters: number;
	readonly snap: LegSnap;
	/** The other ways the router found, each a choice. Empty for any leg but a snapped one. */
	readonly alternatives: readonly LegPath[];
}

/** A way the hiker picked for a leg, over the router's own: by the leg's ends, the whole shape. */
export interface LegChoice {
	readonly key: string;
	readonly coordinates: readonly Coordinate[];
	readonly distanceMeters: number;
}

/** The settled legs a drawing was given, by key, the first written first. */
export type LegMemo = ReadonlyMap<string, TrailLeg>;

export const FREEHAND: LegSnap = { status: 'freehand' };
export const ROUTING: LegSnap = { status: 'routing' };

/** How many settled legs a drawing remembers (TrailLegMemo.swift:63). */
const REMEMBERED_LEGS = 256;

/** A leg that follows nothing yet: the straight line between its ends. Every leg starts here. */
export function straightLeg(id: string, ends: TrailLegEnds): TrailLeg {
	return {
		id,
		ends,
		key: legKey(ends),
		coordinates: [ends.start, ends.end],
		distanceMeters: distanceMeters(ends.start, ends.end),
		snap: FREEHAND,
		alternatives: []
	};
}

/** `leg` straightened again, with nothing on offer: what turning Follow Paths off does. */
export function straightened(leg: TrailLeg): TrailLeg {
	if (leg.drawing) return leg;
	return straightLeg(leg.id, leg.ends);
}

/** `leg` drawn as `route` said. */
export function answered(leg: TrailLeg, route: LegRoute): TrailLeg {
	return {
		...leg,
		coordinates: route.coordinates,
		distanceMeters: route.distanceMeters,
		snap: route.snap,
		alternatives: route.alternatives
	};
}

/** Whether asking again could change `snap`: a refusal. */
export function isRetryable(snap: LegSnap): boolean {
	return snap.status === 'refused';
}

/** Whether `snap` is straight because no path could be followed: a gap or a refusal. */
export function isDegraded(snap: LegSnap): boolean {
	return snap.status === 'drawn' || snap.status === 'unmapped' || snap.status === 'refused';
}

/** What a leg in `snap` has to say, or `null` for one that went as asked (TrailLeg.swift:141-188). */
export function noticeOf(snap: LegSnap): LegNotice | null {
	switch (snap.status) {
		case 'drawn':
			return 'drawn';
		case 'refused':
			return 'unavailable';
		case 'unmapped':
			return snap.gap;
		case 'routing':
			return 'routing';
		default:
			return null;
	}
}

/**
 * `leg` with alternative `index` drawn and the way it drew offered in its
 * place, or `null` for an index that is not there (TrailLeg.swift:265-279).
 */
export function choosing(leg: TrailLeg, index: number): TrailLeg | null {
	const taken = leg.alternatives[index];
	if (taken === undefined) return null;
	const alternatives = [...leg.alternatives];
	alternatives[index] = { coordinates: leg.coordinates, distanceMeters: leg.distanceMeters };
	return {
		...leg,
		coordinates: taken.coordinates,
		distanceMeters: taken.distanceMeters,
		alternatives
	};
}

/** The way `leg` draws, as a choice to remember. */
export function choiceOf(leg: TrailLeg): LegChoice {
	return { key: leg.key, coordinates: leg.coordinates, distanceMeters: leg.distanceMeters };
}

/**
 * `leg` drawn the way `choice` went: the alternative it matches if the router
 * offered it again, and otherwise the choice itself, with the router's ways
 * offered in its place (TrailLeg.swift:288-305).
 */
export function taking(leg: TrailLeg, choice: LegChoice): TrailLeg {
	if (sameShape(choice.coordinates, leg.coordinates)) return leg;
	const index = leg.alternatives.findIndex((way) => sameShape(way.coordinates, choice.coordinates));
	if (index >= 0) return choosing(leg, index) ?? leg;
	return {
		...leg,
		coordinates: choice.coordinates,
		distanceMeters: choice.distanceMeters,
		snap: { status: 'snapped' },
		alternatives: [
			{ coordinates: leg.coordinates, distanceMeters: leg.distanceMeters },
			...leg.alternatives
		]
	};
}

/** The legs end to end, each joint once: the first leg whole, then each other without its first point. */
export function flattened(legs: readonly TrailLeg[]): Coordinate[] {
	const [first, ...rest] = legs;
	if (first === undefined) return [];
	return [...first.coordinates, ...rest.flatMap((leg) => leg.coordinates.slice(1))];
}

/**
 * `memo` with every settled leg of `legs` in it: a snapped or unmapped one,
 * an answer, and never a refusal or a leg still waiting. A key written again
 * keeps its place; past 256, the first written go (TrailLegMemo.swift:58-104).
 */
export function remembering(memo: LegMemo, legs: readonly TrailLeg[]): LegMemo {
	const settled = legs.filter(
		(leg) =>
			!leg.drawing &&
			(leg.snap.status === 'snapped' || leg.snap.status === 'unmapped') &&
			memo.get(leg.key) !== leg
	);
	if (settled.length === 0) return memo;
	const next = new Map(memo);
	for (const leg of settled) {
		next.set(leg.key, leg);
		for (const oldest of next.keys()) {
			if (next.size <= REMEMBERED_LEGS) break;
			next.delete(oldest);
		}
	}
	return next;
}

/** Whether two shapes are the same points, exactly. */
function sameShape(first: readonly Coordinate[], second: readonly Coordinate[]): boolean {
	return (
		first.length === second.length &&
		first.every(
			(point, index) =>
				point.latitude === second[index]?.latitude && point.longitude === second[index].longitude
		)
	);
}

export function drawnLeg(
	leg: TrailLeg,
	drawing: Drawing,
	coordinates: readonly Coordinate[]
): TrailLeg {
	return {
		...leg,
		drawing,
		coordinates,
		distanceMeters: pathLengthMeters(coordinates),
		alternatives: [],
		snap: drawing === 'path' ? { status: 'snapped' } : { status: 'drawn' }
	};
}

// A stop on an existing vertex replaces it. Keeping both would
// duplicate the bend in the link and in an exported track.
function halves(line: readonly Coordinate[], cut: number, point: Coordinate) {
	const prefix = line.slice(0, cut);
	const suffix = line.slice(cut);
	if (prefix.length > 1 && distanceMeters(prefix[prefix.length - 1] ?? point, point) === 0)
		prefix.pop();
	if (suffix.length > 1 && distanceMeters(suffix[0] ?? point, point) === 0) suffix.shift();

	return { prefix, suffix };
}

// A stop dropped into a drawn way divides its shape at the nearest
// segment. Asking the router for both halves would discard the detour.
export function splitDrawing(leg: TrailLeg, legs: readonly TrailLeg[], index: number) {
	const left = legs[index],
		right = legs[index + 1];
	if (!leg.drawing || !left || !right) return legs;
	const point = left.ends.end;
	let nearest = Infinity,
		cut = 1;
	const line = leg.coordinates;
	for (const [i, b] of line.entries()) {
		const a = line[i - 1];
		if (!a) continue;
		const { offRouteMeters } = projectOntoSegment(point, a, b);
		if (offRouteMeters < nearest) {
			nearest = offRouteMeters;
			cut = i;
		}
	}
	const result = [...legs];
	const kind = leg.drawing === 'path' && nearest > SNAP_RADIUS_METERS ? 'unchecked' : leg.drawing;
	const { prefix, suffix } = halves(line, cut, point);
	result[index] = drawnLeg({ ...left, splitFrom: leg }, kind, [...prefix, point]);
	result[index + 1] = drawnLeg({ ...right, splitFrom: leg }, kind, [point, ...suffix]);
	return result;
}

// Links carry the two halves themselves. After reload the stop becomes
// an interior vertex, so the detour still survives its removal.
export function joinedDrawing(
	before: readonly TrailLeg[],
	after: readonly TrailLeg[],
	index: number,
	loop: boolean
) {
	// Removing the first stop rotates the loop. Its two sides become
	// the way back to the new start, one slot earlier than before.
	const rotates = index === 0 && loop;
	const slot = rotates ? after.length - 1 : index - 1;
	const left = before.at(index - 1),
		right = before[index],
		leg = after[slot];
	if (!left?.drawing || !right?.drawing || !leg) return after;
	const result = [...after];
	if (left.splitFrom && left.splitFrom === right.splitFrom && left.splitFrom.key === leg.key)
		result[slot] = left.splitFrom;
	else {
		const kind = left.drawing === right.drawing ? left.drawing : 'unchecked';
		result[slot] = drawnLeg(leg, kind, flattened([left, right]));
	}
	return result;
}
