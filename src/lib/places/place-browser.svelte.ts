import { placeName } from './place-square.ts';
import { fill, type Catalog } from '#lib/general/catalog.ts';
import type { RoutePoint } from '#lib/hikes/route.ts';
import { boundedTitle } from '#lib/general/bounded-text.ts';
import { longitudeNear } from '#lib/general/geodesy.ts';
import type { SharedPlace } from '#lib/hikes/share-document.ts';
import { IOS_WAYPOINTS } from '#lib/hikes/gpx/gpx-reader.ts';
import type { MapContent } from '#lib/map/map-content.ts';
import type { MapMarker } from '#lib/map/map-surface.ts';
import { KINDS, type Place } from './place-square.ts';
import type { Found, Row } from './place-library.ts';
import { samePosition, REACHES, type Search } from './place-search.ts';

type Read = (search: Search | readonly RoutePoint[], signal: AbortSignal) => Promise<Found>;
type Status = 'idle' | 'loading' | 'tooWide' | 'ready' | 'partial' | 'unavailable';
// A page of results keeps the list, the tab order and the DOM markers bounded.
const PAGE_SIZE = 25;
export class PlaceBrowser {
	readonly #read: Read;
	#request: AbortController | undefined;
	#status = $state<Status>('idle');
	#rows = $state.raw<readonly Row[]>([]);
	#around = $state(false);
	#offset = $state(0);
	#added = $state.raw<readonly Place[]>([]);
	#card = $state.raw<Place | null>(null);
	#kinds = $state.raw<readonly string[]>(KINDS.map((k) => k.label));
	#reach = $state<number>(REACHES[2]);
	#capacity = $state(0);
	#reserved = $state.raw<readonly SharedPlace[]>([]);
	reserve(stops: readonly SharedPlace[]) {
		this.#capacity = IOS_WAYPOINTS - stops.length;
		this.#reserved = stops;
		if (this.#offset >= this.count) this.#offset = 0;
		this.#added = this.#added.filter((place) => !this.#included(place));
	}
	#included(place: Place) {
		return this.#reserved.some((stop) => samePosition(stop, place));
	}
	constructor(read: Read, existing: number) {
		this.#read = read;
		this.#capacity = IOS_WAYPOINTS - existing;
	}
	get status() {
		return this.#status;
	}
	get around() {
		return this.#around;
	}
	get card() {
		return this.#card;
	}
	get added() {
		return this.#added;
	}
	get full() {
		return this.#added.length >= this.#capacity;
	}
	get kinds() {
		return this.#kinds;
	}
	get reach() {
		return this.#reach;
	}
	choose(kinds: readonly string[], reach: number): void {
		this.#offset = 0;
		this.#kinds = kinds;
		this.#reach = reach;
	}
	#matches = $derived.by(() => {
		const kinds = this.#kinds;
		return this.#rows.filter(
			({ place, off }) =>
				kinds.includes(place.kind.label) &&
				(off === null || off <= this.#reach) &&
				!this.#included(place)
		);
	});
	get count() {
		return this.#matches.length;
	}
	get first() {
		return this.#offset + 1;
	}
	get rows() {
		return this.#matches.slice(this.#offset, this.#offset + PAGE_SIZE);
	}
	page(direction: 1 | -1): void {
		const offset = this.#offset + direction * PAGE_SIZE;
		if (offset >= 0 && offset < this.count) this.#offset = offset;
	}
	open(place: Place | null): void {
		this.#card = place;
	}
	has(place: Place): boolean {
		return this.#added.some((p) => p.id === place.id);
	}
	toggle(place: Place): void {
		if (this.has(place)) this.#added = this.#added.filter((p) => p.id !== place.id);
		else if (!this.full) this.#added = [...this.#added, place];
	}
	waypoints(existing: readonly SharedPlace[]): SharedPlace[] {
		return [
			...existing,
			...this.#added.map(({ latitude, longitude, name, kind }) => ({
				latitude,
				longitude,
				name: boundedTitle(name) ?? kind.label,
				kind: kind.symbol,
				note: null
			}))
		];
	}
	stop(): void {
		this.#request?.abort();
	}
	async search(search: Search | readonly RoutePoint[] | null, around: boolean): Promise<void> {
		this.stop();
		this.#around = around;
		this.#rows = [];
		this.#offset = 0;
		this.#card = null;
		if (!search) {
			this.#status = 'tooWide';
			return;
		}
		this.#status = 'loading';
		const request = new AbortController();
		this.#request = request;
		try {
			const result = await this.#read(search, request.signal);
			if (request.signal.aborted) return;
			this.#rows = result.rows;
			this.#status = result.partial ? (result.rows.length ? 'partial' : 'unavailable') : 'ready';
		} catch (error) {
			if (!request.signal.aborted)
				this.#status = error instanceof RangeError ? 'tooWide' : 'unavailable';
		}
	}
	withPins(t: Catalog, content: MapContent): MapContent {
		const frame = content.frame;
		const middle = frame ? (frame.east + frame.west) / 2 : 0;
		const pins = this.rows.map(({ place }, index): MapMarker => ({
			id: 'osm-' + place.id,
			role: 'place',
			coordinate: { latitude: place.latitude, longitude: longitudeNear(place.longitude, middle) },
			label: fill(t.placePin, { name: placeName(t, place), number: index + this.first }),
			symbol: place.kind.symbol,
			glyph: null,
			draggable: false,
			action: { icon: place.kind.icon, open: () => this.open(place) }
		}));
		return { ...content, markers: [...content.markers, ...pins] };
	}
}
