import { fill, type Catalog, type Label } from '#lib/general/catalog.ts';
//
// The trail being drawn, before it is a file: the iOS app's `TrailDraft`
// (TrailDraft.swift, TrailStop.swift), as a value. Every edit is a function
// that answers a new draft, or the same one when nothing changed, so whoever
// holds it can tell an edit that did something from one that did not.
//
// The stops are what the hiker put down; the legs are what runs between
// them, and what is drawn and measured. A loop has one leg more, from the
// last stop back to the first, which carries the first stop's id. The legs
// are rebuilt after every edit, each kept where its ends are unchanged, or
// found again in the drawing's memo of settled legs while Follow Paths is
// on, so a stop put back where it was restores its legs instead of asking
// for them again. A new leg is born straight and `freehand`, and is marked
// `routing` by whoever asks a router about it.
//
// The way a hiker picked among the router's is not an answer the router
// would give again, so it is kept apart, by its leg's ends, and laid back
// over each answer for those ends as it lands.
//
// Undo keeps the drawing and its choices together. A route found later
// can still fill in a leg that was waiting when this draft was put aside.
//

import type { Coordinate } from '#lib/general/geodesy.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import { legKey, type LegRoute, type TrailLegEnds } from '#lib/routing/trail-leg-router.ts';
import {
	answered,
	choiceOf,
	choosing,
	flattened,
	FREEHAND,
	isDegraded,
	isRetryable,
	noticeOf,
	remembering,
	ROUTING,
	straightened,
	straightLeg,
	splitDrawing,
	joinedDrawing,
	taking,
	type LegChoice,
	type LegMemo,
	type LegNotice,
	type TrailLeg
} from './trail-leg.ts';

/** One stop the hiker put down. */
export interface TrailStop extends Coordinate {
	readonly id: string;
	/** What the spot is called, or empty for one nothing has named. */
	readonly name: string;
	readonly fallback?: Label;
	/** Only places become waypoints. A path name merely helps identify a stop. */
	readonly symbol?: string;
	/** A named place can be beside the path the stop stands on. */
	readonly placeAt?: Coordinate;
	/** How high the spot is, or `null` until it is known. A stop that moves loses it. */
	readonly heightMeters: number | null;
}

/** What a stop is to the route: where it starts, a stop by its pin's number, or where it ends. */
export type StopRole =
	| { readonly kind: 'start' }
	| { readonly kind: 'stop'; readonly number: number }
	| { readonly kind: 'end' };

/** An end of the route: the start or the destination. */
export type RouteEnd = 'start' | 'end';

/** A row of the route's list: a stop, or a field still waiting for one. */
export type StopSlot =
	| { readonly kind: 'open'; readonly role: RouteEnd }
	| { readonly kind: 'stop'; readonly index: number; readonly id: string };

export interface TrailDraft {
	readonly stops: readonly TrailStop[];
	readonly legs: readonly TrailLeg[];
	/** Whether the one stop of a one-stop draft is the destination, the start still open. */
	readonly startIsOpen: boolean;
	/** Whether the route comes back to its first stop: only with three or more. */
	readonly returnsToStart: boolean;
	/** Whether legs follow mapped paths. On, as the app starts. */
	readonly followsPaths: boolean;
	readonly memo: LegMemo;
	/** A drawn return belongs to these stops, never another leg at the same coordinates. */
	readonly savedReturn?: TrailLeg | undefined;
	/** The ways the hiker picked, by their legs' keys. Kept for ends no longer drawn too. */
	readonly choices: ReadonlyMap<string, LegChoice>;
}

export const EMPTY_DRAFT: TrailDraft = {
	stops: [],
	legs: [],
	startIsOpen: false,
	returnsToStart: false,
	followsPaths: true,
	memo: new Map(),
	choices: new Map()
};

/** The fewest stops a loop has: two would be the way out walked twice (TrailDraft.swift:801). */
const FEWEST_STOPS_IN_A_LOOP = 3;

/** A stop at `at`, as a tap puts one down: unnamed, its height unknown. */
export function stopAt(id: string, at: Coordinate): TrailStop {
	return { id, latitude: at.latitude, longitude: at.longitude, name: '', heightMeters: null };
}

/** A drawing of `stops`, as a link carries one. */
export function draftOf(
	stops: readonly TrailStop[],
	flags: Pick<TrailDraft, 'startIsOpen' | 'returnsToStart' | 'followsPaths'>
): TrailDraft {
	return rebuilt({
		...EMPTY_DRAFT,
		...flags,
		stops,
		startIsOpen: stops.length === 1 && flags.startIsOpen
	});
}

// MARK: Reading a draft

/** What the stop at `index` is to the route (TrailDraft.swift:466-469, TrailStop.swift:124-138). */
export function roleOf(draft: TrailDraft, index: number): StopRole {
	const count = draft.stops.length;
	if (count === 1 && draft.startIsOpen) return { kind: 'end' };
	if (index === 0) return { kind: 'start' };
	if (index === count - 1 && !draft.returnsToStart) return { kind: 'end' };
	return { kind: 'stop', number: index + 1 };
}

/** What a row reads for a stop nothing named: "Start", "Stop 3", "Destination". */
export function roleTitle(t: Catalog, role: StopRole): string {
	if (role.kind === 'start') return t.start;
	if (role.kind === 'end') return t.destination;
	return fill(t.stopNumber, { number: role.number });
}

/**
 * The route list's rows: two open fields over no stop, one open field
 * beside a lone stop, and the stops themselves from two on (TrailStop.swift:184-191).
 */
export function slotsOf(draft: TrailDraft): StopSlot[] {
	const stops = draft.stops.map((stop, index): StopSlot => ({ kind: 'stop', index, id: stop.id }));
	if (stops.length === 0) {
		return [
			{ kind: 'open', role: 'start' },
			{ kind: 'open', role: 'end' }
		];
	}
	if (stops.length > 1) return stops;
	return draft.startIsOpen
		? [{ kind: 'open', role: 'start' }, ...stops]
		: [...stops, { kind: 'open', role: 'end' }];
}

/** The open field a stop goes into first, the start before the destination, or `null` for none. */
export function openField(draft: TrailDraft): RouteEnd | null {
	if (draft.stops.length === 0) return 'start';
	if (draft.stops.length > 1) return null;
	return draft.startIsOpen ? 'start' : 'end';
}

/** Whether there is a line: no field is open. */
export function canBeSaved(draft: TrailDraft): boolean {
	return draft.stops.length > 1;
}

/** How far along the line each stop is: 0 for the first, then the total after each leg. */
export function distancesAlongLine(draft: TrailDraft): number[] {
	if (draft.stops.length === 0) return [];
	const totals = [0];
	for (const leg of draft.legs) totals.push((totals.at(-1) ?? 0) + leg.distanceMeters);
	return totals;
}

/** The whole line's length, along what is drawn. */
export function lineMeters(draft: TrailDraft): number {
	return distancesAlongLine(draft).at(-1) ?? 0;
}

/** The whole line, the legs end to end with each joint once, or the stop itself for one. */
export function routeCoordinates(draft: TrailDraft): Coordinate[] {
	if (draft.legs.length === 0) {
		return draft.stops.map(({ latitude, longitude }) => ({ latitude, longitude }));
	}
	return flattened(draft.legs);
}

/** Whether a leg is waiting for its answer. */
export function isRouting(draft: TrailDraft): boolean {
	return draft.legs.some((leg) => leg.snap.status === 'routing');
}

/** Whether Try Again has anything to ask. */
export function hasRetryableLegs(draft: TrailDraft): boolean {
	return draft.legs.some((leg) => isRetryable(leg.snap));
}

/**
 * The worst thing any leg has to say, or `null`: a refusal, which a tap can
 * fix, before a gap, before a path being found (TrailDraft.swift:345-353).
 */
export function worstNotice(draft: TrailDraft): LegNotice | null {
	const leg =
		draft.legs.find((each) => isRetryable(each.snap)) ??
		draft.legs.find((each) => isDegraded(each.snap)) ??
		draft.legs.find((each) => each.snap.status === 'routing');
	return leg === undefined ? null : noticeOf(leg.snap);
}

/** What a notice says, in a line under the route. */
export function noticeText(t: Catalog, notice: LegNotice): string {
	switch (notice) {
		case 'drawn':
			return t.keptAsDrawn;
		case 'unavailable':
			return t.osmUnavailable;
		case 'noPathBetween':
			return t.noPath;
		case 'tooFarApart':
			return t.tooFar;
		case 'routing':
			return t.findingPath;
	}
}

/** Whether a notice is a warning, drawn as one: only a refusal is. */
export function isWarning(notice: LegNotice): boolean {
	return notice === 'unavailable';
}

/** Whether the route could come back to its start, and does not yet. */
export function offersReturnToStart(draft: TrailDraft): boolean {
	return !draft.returnsToStart && draft.stops.length >= FEWEST_STOPS_IN_A_LOOP;
}

// MARK: Editing a draft

/** `stop` added at the end of the route: in a loop, the last stop before the way back. */
export function appendingStop(draft: TrailDraft, stop: TrailStop): TrailDraft {
	return rebuilt({ ...draft, stops: [...draft.stops, stop], startIsOpen: false });
}

/** `stop` put into the open field for `role`. Nothing happens when that field is not open. */
export function fillingField(draft: TrailDraft, role: RouteEnd, stop: TrailStop): TrailDraft {
	const open = slotsOf(draft).some((slot) => slot.kind === 'open' && slot.role === role);
	if (!open) return draft;
	const stops = role === 'start' ? [stop, ...draft.stops] : [...draft.stops, stop];
	return rebuilt({ ...draft, stops, startIsOpen: stops.length === 1 && role === 'end' });
}

/** `stop` put into the leg at `index`, between the two stops it joins (TrailDraft.swift:810-821). */
export function insertingStop(draft: TrailDraft, stop: TrailStop, index: number): TrailDraft {
	const source = draft.legs[index];
	if (!source) return draft;
	const stops = [...draft.stops];
	stops.splice(index + 1, 0, stop);
	const next = rebuilt({ ...draft, stops });
	return source.drawing ? { ...next, legs: splitDrawing(source, next.legs, index) } : next;
}

/**
 * The stop at `index` moved to `to`. Its name and height go: they were of
 * the spot it left (TrailDraft.swift:728-756). A stop that did not move is
 * no edit.
 */
export function movingStop(draft: TrailDraft, index: number, to: Coordinate): TrailDraft {
	const stop = draft.stops[index];
	if (stop === undefined || (stop.latitude === to.latitude && stop.longitude === to.longitude)) {
		return draft;
	}
	const stops = [...draft.stops];
	stops[index] = stopAt(stop.id, to);
	return rebuilt({ ...draft, stops });
}

/**
 * The stop at `index` taken out. A route cut to one stop keeps it in the
 * field it was in: delete the start of two, and what is left is still the
 * destination, the start open again (TrailDraft.swift:828-835).
 */
export function removingStop(draft: TrailDraft, index: number): TrailDraft {
	if (draft.stops[index] === undefined) return draft;
	const kept = draft.stops.filter((_, each) => each !== index);
	const leftIndex = index === 0 ? 1 : 0;
	const wasDestination = kept.length === 1 && roleOf(draft, leftIndex).kind === 'end';
	const next = rebuilt({ ...draft, stops: kept, startIsOpen: wasDestination });
	return { ...next, legs: joinedDrawing(draft.legs, next.legs, index, next.returnsToStart) };
}

/** The stop at `index` moved one place up the list or down it: Move Up and Move Down. */
export function reorderingStop(draft: TrailDraft, index: number, by: -1 | 1): TrailDraft {
	const target = index + by;
	const stop = draft.stops[index];
	const other = draft.stops[target];
	if (stop === undefined || other === undefined) return draft;
	const stops = [...draft.stops];
	stops[index] = other;
	stops[target] = stop;
	return rebuilt({ ...draft, stops });
}

/** The route closed into a loop, or opened again. Refused for fewer than three stops. */
export function settingReturnsToStart(draft: TrailDraft, returns: boolean): TrailDraft {
	const wanted = returns && draft.stops.length >= FEWEST_STOPS_IN_A_LOOP;
	if (wanted === draft.returnsToStart) return draft;
	const last = draft.legs.at(-1);
	const savedReturn = !wanted && last?.drawing ? last : draft.savedReturn;
	return rebuilt({ ...draft, savedReturn, returnsToStart: wanted });
}

/**
 * Follow Paths turned on or off. Off straightens every leg at once, so the
 * line never claims to follow paths it was told not to; on leaves them for a
 * router to answer again (TrailDraft.swift:631-639).
 */
export function settingFollowsPaths(draft: TrailDraft, follows: boolean): TrailDraft {
	if (follows === draft.followsPaths) return draft;
	if (follows) return { ...draft, followsPaths: true };
	return published({ ...draft, followsPaths: false }, draft.legs.map(straightened));
}

/** Alternative `alternative` of the leg at `index` drawn, the way it drew offered in its place. */
export function choosingAlternative(
	draft: TrailDraft,
	index: number,
	alternative: number
): TrailDraft {
	const leg = draft.legs[index];
	const chosen = leg === undefined ? null : choosing(leg, alternative);
	if (chosen === null) return draft;
	const legs = [...draft.legs];
	legs[index] = chosen;
	const choices = new Map(draft.choices).set(chosen.key, choiceOf(chosen));
	return published({ ...draft, choices }, legs);
}

/** What a later answer says a stop is called, or how high it is: by its id, and only where it still stands. */
export function describingStop(
	draft: TrailDraft,
	id: string,
	at: Coordinate,
	description: { readonly name?: string; readonly heightMeters?: number }
): TrailDraft {
	const index = draft.stops.findIndex(
		(stop) => stop.id === id && stop.latitude === at.latitude && stop.longitude === at.longitude
	);
	const stop = draft.stops[index];
	if (stop === undefined) return draft;
	// A name is never written over: a stop already named keeps it.
	const name = stop.name === '' && description.name !== undefined ? description.name : stop.name;
	const heightMeters = description.heightMeters ?? stop.heightMeters;
	if (name === stop.name && heightMeters === stop.heightMeters) return draft;
	const stops = [...draft.stops];
	stops[index] = { ...stop, name, heightMeters };
	return { ...draft, stops };
}

// MARK: Routing, driven by whoever holds the draft

/**
 * The legs that want an answer and have none, in drawing order: every
 * freehand leg while Follow Paths is on, and the refused ones too on Try
 * Again (TrailDraft.swift:500-512).
 */
export function legsAwaitingRoutes(draft: TrailDraft, retryingRefusals: boolean): TrailLegEnds[] {
	if (!draft.followsPaths) return [];
	return draft.legs
		.filter((leg) => leg.snap.status === 'freehand' || (retryingRefusals && isRetryable(leg.snap)))
		.map((leg) => leg.ends);
}

/** The legs at `keys` marked as waiting, which draws them dashed. */
export function beginningRouting(draft: TrailDraft, keys: Iterable<string>): TrailDraft {
	const waiting = new Set(keys);
	return published(
		draft,
		draft.legs.map((leg) =>
			!leg.drawing && waiting.has(leg.key) ? { ...leg, snap: ROUTING } : leg
		)
	);
}

/** Whether the leg at `key` is still there and still waiting: the one a late answer may land on. */
export function isWaiting(draft: TrailDraft, key: string): boolean {
	return draft.legs.some((leg) => leg.key === key && leg.snap.status === 'routing');
}

/**
 * An answer taken, if the leg it is about is still there and still waiting.
 * A way the hiker chose between the same ends is drawn over a way the router
 * found, and offered in its place (TrailDraft.swift:530-545).
 */
export function applyingRoute(draft: TrailDraft, ends: TrailLegEnds, route: LegRoute): TrailDraft {
	const key = legKey(ends);
	if (!isWaiting(draft, key)) return draft;
	const chosen = route.snap.status === 'snapped' ? draft.choices.get(key) : undefined;
	let choices = draft.choices;
	const legs = draft.legs.map((leg) => {
		if (leg.key !== key || leg.snap.status !== 'routing') return leg;
		const drawn = answered(leg, route);
		if (chosen === undefined) return drawn;
		const taken = taking(drawn, chosen);
		choices = new Map(choices).set(key, choiceOf(taken));
		return taken;
	});
	return published({ ...draft, choices }, legs);
}

/** A saved leg can still be waiting for a route that has since arrived.
 * Keep its own choice of way, and return unanswered legs to the queue. */
export function restoringRoutes(
	draft: TrailDraft,
	answers: ReadonlyMap<string, LegRoute>,
	current: TrailDraft
): TrailDraft {
	if (!draft.followsPaths) return draft;
	const pending = new Set(
		current.legs.filter((leg) => leg.snap.status === 'routing').map((leg) => leg.key)
	);
	const legs = draft.legs.map((leg) => {
		if (leg.drawing || leg.snap.status === 'snapped' || leg.snap.status === 'unmapped') return leg;
		if (pending.has(leg.key)) return { ...leg, snap: ROUTING };
		const route = answers.get(leg.key);
		if (route === undefined)
			return leg.snap.status === 'routing' ? { ...leg, snap: FREEHAND } : leg;
		const drawn = answered(leg, route);
		const choice = route.snap.status === 'snapped' ? draft.choices.get(leg.key) : undefined;
		return choice === undefined ? drawn : taking(drawn, choice);
	});
	return published(draft, legs);
}

/** The leg at `ends` given back unanswered, the straight line it already was, to be asked again. */
export function abandoningRouting(draft: TrailDraft, ends: TrailLegEnds): TrailDraft {
	const key = legKey(ends);
	if (!isWaiting(draft, key)) return draft;
	return published(
		draft,
		draft.legs.map((leg) =>
			leg.key === key && leg.snap.status === 'routing' ? { ...leg, snap: FREEHAND } : leg
		)
	);
}

/** Every leg still waiting given back, as closing the maker does. */
export function stoppingRouting(draft: TrailDraft): TrailDraft {
	if (!isRouting(draft)) return draft;
	return published(
		draft,
		draft.legs.map((leg) => (leg.snap.status === 'routing' ? { ...leg, snap: FREEHAND } : leg))
	);
}

// MARK: Private

/**
 * One leg a pair of neighboring stops, and in a loop one more back to the
 * first, each kept from the legs drawn where its ends are, then from the
 * memo while Follow Paths is on, and otherwise born straight (TrailDraft.swift:598-619).
 */
export function rebuilt(draft: TrailDraft): TrailDraft {
	const returnsToStart = draft.returnsToStart && draft.stops.length >= FEWEST_STOPS_IN_A_LOOP;
	const traced = new Map(draft.legs.filter((leg) => leg.drawing).map((leg) => [leg.id, leg]));
	if (
		returnsToStart &&
		draft.savedReturn &&
		draft.stops[0]?.id === draft.savedReturn.id &&
		!traced.has(draft.savedReturn.id)
	)
		traced.set(draft.savedReturn.id, draft.savedReturn);
	const drawn = new Map(draft.legs.filter((leg) => !leg.drawing).map((leg) => [leg.key, leg]));
	const pairs = [...adjacentPairs(draft.stops)];
	const [first, last] = [draft.stops[0], draft.stops.at(-1)];
	if (returnsToStart && first !== undefined && last !== undefined) pairs.push([last, first]);
	const legs = pairs.map(([from, to]) => {
		const ends = { start: coordinateOf(from), end: coordinateOf(to) };
		const key = legKey(ends);
		const trace = traced.get(to.id);
		if (trace?.key === key) return trace;
		const kept = drawn.get(key) ?? (draft.followsPaths ? draft.memo.get(key) : undefined);
		return kept === undefined ? straightLeg(to.id, ends) : { ...kept, id: to.id };
	});
	return published({ ...draft, returnsToStart }, legs);
}

/** `legs` drawn, and every settled one among them remembered. */
function published(draft: TrailDraft, legs: readonly TrailLeg[]): TrailDraft {
	return { ...draft, legs, memo: remembering(draft.memo, legs) };
}

function coordinateOf({ latitude, longitude }: Coordinate): Coordinate {
	return { latitude, longitude };
}
