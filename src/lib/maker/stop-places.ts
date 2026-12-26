import type { Label } from '#lib/general/catalog.ts';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { boundedTitle } from '#lib/general/bounded-text.ts';
import type { SharedPlace } from '#lib/hikes/share-document.ts';
import type { Place } from '#lib/trails/name-search.ts';
import type { TrailDraft, TrailStop } from './trail-draft.ts';

export interface StopChoice extends Coordinate {
	readonly name?: string;
	readonly fallback?: Label;
	readonly symbol?: string;
}
export function namedStop(stop: TrailStop, at: StopChoice): TrailStop {
	const name = boundedTitle(at.name);
	return name
		? {
				...stop,
				name,
				...(at.fallback ? { fallback: at.fallback } : {}),
				symbol: at.symbol ?? 'place'
			}
		: stop;
}

export function searchedStop(place: Place): StopChoice {
	const { name, longitude, latitude, kind } = place;
	const symbol =
		kind === 'hut' ? 'shelter' : kind === 'peak' || kind === 'pass' ? 'summit' : 'place';
	return { latitude, longitude, name, symbol };
}
export interface Recovered {
	readonly places: readonly StopChoice[];
	readonly partial: boolean;
}
export type ReadStopPlaces = (
	points: readonly Coordinate[],
	signal: AbortSignal
) => Promise<Recovered>;

// A recovered place belongs to the original stop at its original position.
// Keeping this separate from edits lets Undo recover a late answer too.
export function withPlaces(draft: TrailDraft, places: ReadonlyMap<string, StopChoice>): TrailDraft {
	if (!places.size) return draft;
	const stops = draft.stops.map((stop) => {
		const place = places.get(stop.id);
		return place?.latitude === stop.latitude && place.longitude === stop.longitude
			? namedStop(stop, place)
			: stop;
	});
	return { ...draft, stops };
}

export function stopWaypoints(stops: readonly TrailStop[]): SharedPlace[] {
	const places = new Map<string, SharedPlace>();
	for (const { latitude, longitude, name, symbol } of stops) {
		if (symbol)
			places.set(JSON.stringify([latitude, longitude, name]), {
				latitude,
				longitude,
				name,
				kind: symbol,
				note: null
			});
	}
	return [...places.values()];
}
