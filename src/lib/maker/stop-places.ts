import type { Coordinate } from '#lib/general/geodesy.ts';
import { boundedTitle } from '#lib/general/bounded-text.ts';
import type { SharedPlace } from '#lib/hikes/share-document.ts';
import type { Place } from '#lib/places/place-square.ts';
import type { TrailDraft, TrailStop } from './trail-draft.ts';

export interface StopChoice extends Coordinate {
	readonly name?: string;
	readonly symbol?: string;
}
export function namedStop(stop: TrailStop, at: StopChoice): TrailStop {
	const name = boundedTitle(at.name);
	return name ? { ...stop, name, symbol: at.symbol ?? 'place' } : stop;
}

export type ReadStopPlaces = (
	points: readonly Coordinate[],
	signal: AbortSignal
) => Promise<readonly Place[]>;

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
