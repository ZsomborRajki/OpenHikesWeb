//
// Where a click puts a new stop, as the iOS app works it out
// (TrailStopPlacement.swift:73-85).
//
// An open start or destination is filled first. A spot on the drawn line goes
// into the leg it is on, which the map says, since it is a question of where
// the pointer was. A spot anywhere else is the new end of the route, which is
// where Apple Maps' own Add Stop puts one; in a loop, the last stop before the
// way back. A drawing with as many stops as its link holds takes no more.
//
// The app's card says where a stop will go and draws the line it would add
// before it is added, and offers to close the loop near the start; the site
// has no card, and adds a stop on the click, so none of that is here.
//

import { MAXIMUM_STOPS } from './draft-link.ts';
import {
	appendingStop,
	fillingField,
	insertingStop,
	openField,
	type RouteEnd,
	type TrailDraft,
	type TrailStop
} from './trail-draft.ts';

/** Where a new stop joins the route: an open field, a leg by its index, or the end. */
type StopPlacement =
	| { readonly kind: 'field'; readonly role: RouteEnd }
	| { readonly kind: 'leg'; readonly index: number }
	| { readonly kind: 'end' };

/**
 * Where a stop would go: an open field first, then the leg the pointer was
 * on, `onLeg`, when the draft has it, and otherwise the end.
 */
export function placementOf(draft: TrailDraft, onLeg?: number): StopPlacement {
	const field = openField(draft);
	if (field !== null) return { kind: 'field', role: field };
	if (onLeg !== undefined && draft.legs[onLeg] !== undefined) return { kind: 'leg', index: onLeg };
	return { kind: 'end' };
}

/** Whether `draft` holds as many stops as its link can, and takes no more. */
export function isFull(draft: TrailDraft): boolean {
	return draft.stops.length >= MAXIMUM_STOPS;
}

/** `stop` added where `placement` says, unless the drawing is full. */
export function placingStop(
	draft: TrailDraft,
	stop: TrailStop,
	placement: StopPlacement
): TrailDraft {
	if (isFull(draft)) return draft;
	switch (placement.kind) {
		case 'field':
			return fillingField(draft, placement.role, stop);
		case 'leg':
			return insertingStop(draft, stop, placement.index);
		case 'end':
			return appendingStop(draft, stop);
	}
}
