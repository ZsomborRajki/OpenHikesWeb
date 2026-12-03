//
// Where Add Stop puts a spot, worked out before it is done, as the iOS app
// works it out (TrailStopPlacement.swift).
//
// An open start or destination is filled first. A spot on the drawn line goes
// into the leg it is on, which the map says, since it is a question of where
// the pointer was. A spot anywhere else is the new end of the route, which is
// where Apple Maps' own Add Stop puts one; in a loop, the last stop before the
// way back. Where it will go is said and drawn before it is done, from the
// same placement Add Stop then acts on, so what is promised is what happens.
//

import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import {
	appendingStop,
	fillingField,
	insertingStop,
	offersReturnToStart,
	openField,
	type RouteEnd,
	type TrailDraft,
	type TrailStop
} from './trail-draft.ts';

/** Where a new stop joins the route: an open field, a leg by its index, or the end. */
export type StopPlacement =
	| { readonly kind: 'field'; readonly role: RouteEnd }
	| { readonly kind: 'leg'; readonly index: number }
	| { readonly kind: 'end' };

/** How near the first stop a spot closes the route into a loop (RouteShape.swift:102). */
const CLOSING_TOLERANCE_METERS = 150;

/**
 * Where a stop would go: an open field first, then the leg the pointer was
 * on, `onLeg`, when the draft has it, and otherwise the end (TrailStopPlacement.swift:73-85).
 */
export function placementOf(draft: TrailDraft, onLeg?: number): StopPlacement {
	const field = openField(draft);
	if (field !== null) return { kind: 'field', role: field };
	if (onLeg !== undefined && draft.legs[onLeg] !== undefined) return { kind: 'leg', index: onLeg };
	return { kind: 'end' };
}

/** `stop` added where `placement` says. */
export function placingStop(
	draft: TrailDraft,
	stop: TrailStop,
	placement: StopPlacement
): TrailDraft {
	switch (placement.kind) {
		case 'field':
			return fillingField(draft, placement.role, stop);
		case 'leg':
			return insertingStop(draft, stop, placement.index);
		case 'end':
			return appendingStop(draft, stop);
	}
}

/**
 * What the card says about where a stop will go, by the pins' numbers, or
 * `null` into an open field, whose row says it already (TrailStopPlacement.swift:118-132).
 */
export function placementHint(draft: TrailDraft, placement: StopPlacement): string | null {
	switch (placement.kind) {
		case 'field':
			return null;
		case 'end':
			return draft.returnsToStart ? 'Last stop before the way back' : 'New end of the route';
		case 'leg': {
			const count = draft.stops.length;
			if (count === 0) return null;
			const before = placement.index + 1;
			const after = ((placement.index + 1) % count) + 1;
			return `Between ${String(before)} and ${String(after)}`;
		}
	}
}

/**
 * The line a stop would add, drawn dashed before it is added: from the stop
 * it would follow, through the spot, to the stop it would come before. Empty
 * where there is nothing to join it to (TrailStopPlacement.swift:137-153).
 */
export function previewLine(
	draft: TrailDraft,
	placement: StopPlacement,
	at: Coordinate
): Coordinate[] {
	const [first, last] = [draft.stops[0], draft.stops.at(-1)];
	switch (placement.kind) {
		case 'field':
			if (first === undefined) return [];
			return placement.role === 'start' ? [at, point(first)] : [point(first), at];
		case 'leg': {
			const leg = draft.legs[placement.index];
			return leg === undefined ? [] : [leg.ends.start, at, leg.ends.end];
		}
		case 'end':
			if (last === undefined) return [];
			return draft.returnsToStart && first !== undefined
				? [point(last), at, point(first)]
				: [point(last), at];
	}
}

/** Whether a spot is where an open route of three stops or more would close into a loop. */
export function closesLoop(draft: TrailDraft, at: Coordinate): boolean {
	const first = draft.stops[0];
	if (!offersReturnToStart(draft) || first === undefined) return false;
	return distanceMeters(first, at) <= CLOSING_TOLERANCE_METERS;
}

/** The way back closing the loop would add: from the last stop to the first, or nothing. */
export function returnPreviewLine(draft: TrailDraft): Coordinate[] {
	const [first, last] = [draft.stops[0], draft.stops.at(-1)];
	if (!offersReturnToStart(draft) || first === undefined || last === undefined) return [];
	return [point(last), point(first)];
}

function point({ latitude, longitude }: Coordinate): Coordinate {
	return { latitude, longitude };
}
