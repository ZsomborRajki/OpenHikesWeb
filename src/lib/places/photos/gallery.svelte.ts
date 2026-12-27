import { fill, type Catalog } from '#lib/general/catalog.ts';
import { SvelteSet } from 'svelte/reactivity';
import { longitudeNear } from '#lib/general/geodesy.ts';
import { locationBounds } from '#lib/map/map-controls.ts';
import type { MapContent } from '#lib/map/map-content.ts';
import type { MapMarker } from '#lib/map/map-surface.ts';
import type { Pause } from '../place-search.ts';
import type { Candidate, Media } from './media.ts';
import type { Placed } from './selection.ts';

interface Query {
	squares: number[];
	choose(photos: Candidate[], pause: Pause): Placed[] | Promise<Placed[]>;
}

export interface Picture extends Placed {
	preview: Blob;
}

export class Gallery {
	readonly media: Media;
	readonly #turns: (signal: AbortSignal) => Pause;
	#request?: AbortController;
	#query: Query | undefined;
	#pictures = $state.raw<Picture[]>([]);
	#failed = $state(false);
	#current = $state.raw<Picture>();
	#pointed = $state.raw<Picture>();
	#shown = $state.raw<Picture>();
	#focus = $state.raw<MapContent['focus']>();
	constructor(media: Media, turns: (signal: AbortSignal) => Pause) {
		this.media = media;
		this.#turns = turns;
	}
	get pictures() {
		return this.#pictures;
	}
	get failed() {
		return this.#failed;
	}
	get current() {
		return this.#current;
	}
	get marked() {
		return this.#pointed ?? this.#shown;
	}
	point(picture?: Picture) {
		this.#pointed = picture;
	}
	open(picture?: Picture) {
		this.#current = picture;
	}
	show(picture: Picture) {
		this.#shown = picture;
		this.#pointed = undefined;
		this.#focus = locationBounds({ ...picture.pin, accuracy: 250 });
	}
	remove(picture: Picture, failed = false) {
		if (this.#current === picture) this.open();
		if (this.#pointed === picture) this.point();
		if (this.#shown === picture) this.#shown = undefined;
		this.#pictures = this.#pictures.filter((p) => p !== picture);
		if (failed) this.#failed = true;
	}

	clear() {
		this.#request?.abort();
		this.#pictures = [];
		this.#query = undefined;
		this.#current = undefined;
		this.#pointed = undefined;
		this.#shown = undefined;
		this.#focus = undefined;
		this.#failed = false;
	}
	async search(query: Query) {
		this.clear();
		this.#query = query;
		await this.retry();
	}
	async retry() {
		const query = this.#query;
		if (!query || this.media.saveData()) return;
		this.#request?.abort();
		const request = new AbortController();
		this.#request = request;
		const { signal } = request;
		this.#failed = false;
		const results = await Promise.allSettled(
			query.squares.map(async (square) => this.media.photos(square, signal))
		);
		if (signal.aborted) return;
		const photos = unique(results);
		this.#failed = results.some((r) => r.status === 'rejected');
		if (!photos.length) return;
		try {
			const chosen = await query.choose(photos, this.#turns(signal));
			signal.throwIfAborted();
			const order = chosen.map((p) => p.photo.thumbnail);
			this.#pictures = this.#pictures.filter((p) => order.includes(p.photo.thumbnail));
			await Promise.all(chosen.map(async (item) => this.#load(item, order, signal)));
		} catch {
			if (!request.signal.aborted) this.#failed = true;
		}
	}

	async #load(item: Placed, order: string[], signal: AbortSignal) {
		const path = item.photo.thumbnail;
		if (this.#pictures.some((p) => p.photo.thumbnail === path)) return;
		try {
			const preview = await this.media.image(path, signal);
			if (signal.aborted || preview === 'changed') return;
			this.#pictures = [...this.#pictures, { ...item, preview }].sort(
				(a, b) => order.indexOf(a.photo.thumbnail) - order.indexOf(b.photo.thumbnail)
			);
		} catch {
			if (!signal.aborted) this.#failed = true;
		}
	}

	withPins(t: Catalog, content: MapContent): MapContent {
		const frame = content.frame;
		const markers = this.#pictures.map((p, i): MapMarker => ({
			id: 'photo-' + String(p.photo.id),
			role: 'place',
			label: fill(t.photoPin, { number: i + 1, title: p.photo.title }),
			coordinate: frame
				? {
						latitude: p.pin.latitude,
						longitude: longitudeNear(p.pin.longitude, (frame.east + frame.west) / 2)
					}
				: p.pin,
			draggable: false,
			glyph: String(i + 1),
			symbol: null,
			action: { current: this.marked === p, open: () => this.open(p) }
		}));
		return { ...content, markers: [...content.markers, ...markers], focus: this.#focus };
	}
}

function unique(results: PromiseSettledResult<Candidate[]>[]) {
	const seen = new SvelteSet<number>();
	return results
		.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
		.filter((photo) => {
			if (seen.has(photo.id)) return false;
			seen.add(photo.id);
			return true;
		});
}
