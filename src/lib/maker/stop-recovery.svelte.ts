import { SvelteMap } from 'svelte/reactivity';
import { samePosition } from '#lib/places/place-search.ts';
import type { TrailStop } from './trail-draft.ts';
import type { ReadStopPlaces, StopChoice } from './stop-places.ts';

export class StopRecovery {
	#state = $state<'ready' | 'pending' | 'partial'>('ready');
	#opened: readonly TrailStop[] = [];
	#lookup: AbortController | undefined;
	#places = $state.raw<ReadonlyMap<string, StopChoice>>(new SvelteMap());
	get places() {
		return this.#places;
	}
	status(stops: readonly TrailStop[]) {
		return stops.some(
			(stop) =>
				!this.#places.has(stop.id) &&
				this.#opened.some((original) => original.id === stop.id && samePosition(original, stop))
		)
			? this.#state
			: 'ready';
	}
	clear() {
		this.#lookup?.abort();
		this.#places = new SvelteMap();
		this.#opened = [];
		this.#state = 'ready';
	}
	async open(stops: readonly TrailStop[], read?: ReadStopPlaces) {
		this.clear();
		if (!read || !stops.length) return;
		this.#opened = stops;
		const request = new AbortController();
		this.#lookup = request;
		this.#state = 'pending';
		try {
			const { places: found, partial } = await read(
				stops.map((stop) => stop.placeAt ?? stop),
				request.signal
			);
			if (request.signal.aborted) return;
			const places = new SvelteMap<string, StopChoice>();
			for (const stop of stops) {
				const place = found.find((p) => samePosition(p, stop.placeAt ?? stop));
				if (place)
					places.set(stop.id, {
						latitude: stop.latitude,
						longitude: stop.longitude,
						name: place.name ?? '',
						symbol: place.symbol ?? 'place'
					});
			}
			this.#places = places;
			this.#state = partial ? 'partial' : 'ready';
		} catch {
			if (!request.signal.aborted) this.#state = 'partial';
		}
	}
}
