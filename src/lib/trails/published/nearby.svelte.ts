import { fill, type Catalog } from '#lib/general/catalog.ts';
import { continuousLongitudes, type Coordinate } from '#lib/general/geodesy.ts';
import type { MapContent } from '#lib/map/map-content.ts';
import type { TrailFilters } from '../trail-filters.ts';
import type { Blocks } from './blocks.svelte.ts';
import type { Listing, PhotoPage, publication } from './publication.ts';
import { publicKey } from './publication.ts';

interface Area {
	center: Coordinate;
	radiusMeters: number;
	limit: number;
}
export interface Publications {
	blocks: Blocks;
	find(
		query: { title: string } | (Coordinate & { radiusMeters: number }),
		limit: number,
		allows: (row: Listing) => boolean,
		signal: AbortSignal
	): Promise<{ items: Listing[]; partial: boolean }>;
	lines(
		ids: string[],
		signal: AbortSignal
	): Promise<{ id: string; outline: Coordinate[] | null }[]>;
	detail(id: string, signal: AbortSignal): Promise<ReturnType<typeof publication> | null>;
	more(id: string, cursor: string, signal: AbortSignal): Promise<PhotoPage>;
	photo(id: string, index: number, signal: AbortSignal, width?: 320 | 1280): Promise<Blob>;
}

function matches(row: Listing, filters: TrailFilters) {
	return (
		(filters.minimum === null || row.distanceMeters >= filters.minimum * 1000) &&
		(filters.maximum === null || row.distanceMeters <= filters.maximum * 1000)
	);
}
export class Nearby {
	readonly reader: Publications;
	#rows = $state.raw<Listing[]>([]);
	#lines = $state.raw<{ id: string; outline: Coordinate[] | null }[]>([]);
	#status = $state<'loading' | 'ready' | 'partial' | 'failed'>('loading');
	#attempt = $state(0);
	constructor(reader: Publications) {
		this.reader = reader;
	}
	get status() {
		return this.#status;
	}
	get rows() {
		return this.#rows.filter((person) => this.reader.blocks.allows(person));
	}
	retry() {
		this.#attempt++;
	}
	watch(area: Area | null | undefined, filters: TrailFilters) {
		const attempt = this.#attempt;
		const { blocks } = this.reader;
		const people = blocks.people;
		this.#rows = [];
		this.#lines = [];
		this.#status = 'ready';
		if (!area || blocks.unreadable || filters.loops || filters.network || filters.color) return;
		const request = new AbortController();
		const allows = (row: Listing) =>
			matches(row, filters) && !people.some((p) => p.authorID === row.authorID);
		this.#status = 'loading';
		void this.load(area, allows, request.signal, attempt);
		return () => request.abort();
	}
	private async load(
		{ center, radiusMeters, limit }: Area,
		allows: (row: Listing) => boolean,
		signal: AbortSignal,
		attempt: number
	) {
		let loaded = false;
		try {
			const { items, partial } = await this.reader.find(
				{ ...center, radiusMeters },
				limit,
				allows,
				signal
			);
			if (signal.aborted) return;
			this.#rows = items;
			this.#status = partial ? 'partial' : 'ready';
			loaded = true;
			if (!items.length) return;
			const lines = await this.reader.lines(
				items.map((row) => row.id),
				signal
			);
			signal.throwIfAborted();
			if (this.#attempt !== attempt) return;
			this.#lines = lines;
			// An omitted ID is no longer published. A null outline still gets a pin.
			this.#rows = items.filter((row) => lines.some((line) => line.id === row.id));
		} catch {
			if (!signal.aborted) this.#status = loaded ? 'partial' : 'failed';
		}
	}
	map(t: Catalog, base: MapContent, open: (id: string) => void): MapContent {
		const { lines, markers } = base;
		const shown = this.rows;
		const result = {
			...base,
			lines: [...lines],
			markers: [...markers],
			interaction: { ...base.interaction }
		};
		for (const row of shown) {
			const id = publicKey(row.id);
			result.markers.push({
				id,
				coordinate: row,
				label: fill(t.publishedPin, { title: row.title }),
				role: 'place',
				symbol: null,
				glyph: null,
				draggable: false,
				action: { navigates: true, open: () => open(row.id) }
			});
			const outline = this.#lines.find((line) => line.id === row.id)?.outline;
			if (outline && outline.length > 1)
				result.lines.push({
					id,
					pieces: [continuousLongitudes(outline)],
					role: 'route',
					color: null,
					stretches: [],
					pattern: 'solid',
					pressable: true
				});
		}
		result.interaction.onLinePress = (line, at) => {
			const row = shown.find((item) => publicKey(item.id) === line.lineId);
			if (row) open(row.id);
			else base.interaction.onLinePress?.(line, at);
		};
		return result;
	}
}
