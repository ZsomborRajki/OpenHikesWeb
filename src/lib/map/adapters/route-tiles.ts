// A square is not a map tile. Slice and encode it off the main thread
// with MapLibre's own tiler. Only the small binary tile crosses the thread
// boundary. The four levels never share an index.
import { GeoJSONVT, type GeoJSONVTFeature } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import type { Inflate } from '#lib/tiles/packed-bytes.ts';
import type { SquareSource, SquareOutcome } from '#lib/tiles/square-source.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';
import { BUFFER, EXTENT, squaresFor } from '../routes/route-grid.ts';
import { waymark } from '../style/waymarks.ts';
import { routeSigns } from './route-signs.ts';
import { joined, readRouteSquare } from '../routes/route-square.ts';

interface Index {
	index?: GeoJSONVT;
	weight: number;
}

// Bound retained indexes by the points and member records they came
// from as well as by count, including empty ocean squares.
const MAX_WEIGHT = 900000;
const MAX_COUNT = 48;
const EMPTY: Index = { weight: 0 };
type Cache = Map<string, Index>;
interface Result {
	archive: string | undefined;
	partial: boolean;
	data: Uint8Array;
}

async function buildIndex(file: Uint8Array, inflate: Inflate, zoom: number): Promise<Index> {
	let weight = 0;
	const groups = await readRouteSquare(file, inflate, zoom === 7 ? 3 : zoom === 9 ? 2 : 0);
	const features = groups.map(({ routes, mask, lines }) => {
		const coordinates = joined(lines);
		weight += routes.length * 8 + coordinates.reduce((sum, line) => sum + line.length, 0);
		return {
			type: 'Feature' as const,
			geometry: { type: 'MultiLineString' as const, coordinates },
			properties: {
				mask,
				marks: routes.map(waymark).filter((sign) => sign !== undefined),
				members: JSON.stringify(routes, ['id', 'name', 'ref', 'network'])
			}
		};
	});
	// Simplify against the deepest zoom that will use this level, since
	// a vertex smaller than a pixel there is smaller at every earlier zoom.
	const maxZoom = zoom === 7 ? 8 : zoom === 9 ? 10 : zoom === 10 ? 12 : 16;
	const index = new GeoJSONVT(
		{ type: 'FeatureCollection', features },
		{ extent: EXTENT, buffer: BUFFER, maxZoom, tolerance: 2, indexMaxZoom: 0 }
	);
	return { weight, index };
}

function key(tile: SquareTile): string {
	return [tile.zoom, tile.x, tile.y].join('/');
}

export class RouteTiles {
	readonly #squares: SquareSource;
	readonly #inflate: Inflate;
	readonly #archive: () => string | undefined;
	#held: string | undefined;
	#cache: Cache = new Map();
	#reading = new Map<string, Promise<Index | null>>();
	#weight = 0;
	constructor(squares: SquareSource, inflate: Inflate, archive: () => string | undefined) {
		this.#squares = squares;
		this.#inflate = inflate;
		this.#archive = archive;
	}

	async tile(tile: SquareTile, signal: AbortSignal): Promise<Result> {
		// Read the archive name before asking for bytes, even on a cold
		// start. Another reader may retire it while this response is held.
		// Retry once. A second change leaves a gap for the next settle.
		await this.#squares.squares('routes', [], signal);
		signal.throwIfAborted();
		for (let attempt = 0; attempt < 2; attempt++) {
			const archive = this.#archive();
			if (archive !== this.#held) {
				this.#cache = new Map();
				this.#reading = new Map();
				this.#weight = 0;
				this.#held = archive;
			}
			const result = await this.#read(tile, signal, archive);
			if (result) return result;
		}
		return { archive: this.#archive(), partial: true, data: new Uint8Array() };
	}

	async #read(tile: SquareTile, signal: AbortSignal, archive: string | undefined) {
		const cache = this.#cache;
		const wanted = squaresFor(tile);
		const have = wanted.map((t) => this.#hit(key(t)));
		const missing = wanted.filter((_, i) => !have[i]);
		const answers = await this.#squares.squares('routes', missing, signal);
		signal.throwIfAborted();
		if (cache !== this.#cache || archive !== this.#archive()) return;
		const files = new Map(missing.map((t, i) => [key(t), answers[i]]));
		const indexes = await Promise.all(
			wanted.map((t, i) => Promise.resolve(have[i] ?? this.#index(t, files.get(key(t)))))
		);
		signal.throwIfAborted();
		if (cache !== this.#cache || archive !== this.#archive()) return;
		const features: GeoJSONVTFeature[] = [];
		for (const item of indexes) {
			const cut = item?.index?.getTile(tile.zoom, tile.x, tile.y);
			if (cut) for (const feature of cut.features) features.push(feature);
		}
		return {
			archive,
			partial: indexes.includes(null),
			data: fromGeojsonVt(
				{ routes: { features }, signs: { features: routeSigns(features, tile.zoom) } },
				{ extent: EXTENT, version: 2 }
			)
		};
	}

	#hit(name: string) {
		const hit = this.#cache.get(name);
		if (hit) {
			this.#cache.delete(name);
			this.#cache.set(name, hit);
			return hit;
		}
		return this.#reading.get(name);
	}
	#index(tile: SquareTile, answer: SquareOutcome | undefined) {
		const name = key(tile);
		const hit = this.#hit(name);
		if (hit) return hit;
		if (!answer || answer.status === 'unavailable') return null;
		const reading = this.#reading;
		const read =
			answer.status === 'absent'
				? Promise.resolve(EMPTY)
				: buildIndex(answer.file, this.#inflate, tile.zoom);
		const result = read
			.then(
				(item) => {
					if (reading === this.#reading) {
						this.#cache.set(name, item);
						this.#weight += item.weight;
						this.#trim();
					}
					return item;
				},
				() => null
			)
			.finally(() => reading.delete(name));
		reading.set(name, result);
		return result;
	}
	#trim() {
		for (const [name, index] of this.#cache) {
			if (this.#cache.size <= MAX_COUNT && this.#weight <= MAX_WEIGHT) return;
			this.#cache.delete(name);
			this.#weight -= index.weight;
		}
	}
}
