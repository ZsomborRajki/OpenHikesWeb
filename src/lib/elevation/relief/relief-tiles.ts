// ReliefSquares.swift. Neighboring tiles share decoded squares (at most
// 32, about 13 MB). Don't cache failures or mix two builds of the DEM.
import { RELIEF_MIN_ZOOM, type ReliefGrid } from '#lib/tiles/relief-grid.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';
import type { SquareOutcome } from '#lib/tiles/square-source.ts';
import { decodeSquare, type ElevationSquares, type ReadSquare } from '../elevation-loader.ts';
import { reliefFrame } from './relief-frame.ts';
import { sampledHeights, squareId, squaresFor } from './elevation-mosaic.ts';
import { broadSlopes, fineSlopes } from './smoothing.ts';

interface Result {
	readonly archive?: string | undefined;
	readonly partial: boolean;
	readonly grid?: ReliefGrid;
}

const MAX_SQUARES = 32;
type Cache = Map<number, Promise<ReadSquare | undefined>>;

export class ReliefTiles {
	readonly #source: ElevationSquares;
	readonly #archive: () => string | undefined;
	#held: string | undefined;
	#grids = new Map<string, ReliefGrid>();
	#cache: Cache = new Map();

	constructor(source: ElevationSquares, archive: () => string | undefined) {
		this.#source = source;
		this.#archive = archive;
	}

	async tile(tile: SquareTile, signal: AbortSignal): Promise<Result> {
		if (tile.zoom < RELIEF_MIN_ZOOM) return { partial: false };
		const key = [tile.zoom, tile.x, tile.y].join('/');
		await this.#source.squares.squares('elevation', [], signal);
		signal.throwIfAborted();
		for (let attempt = 0; attempt < 2; attempt++) {
			const archive = this.#archive();
			if (archive !== this.#held) {
				this.#held = archive;
				this.#cache = new Map();
				this.#grids.clear();
			}
			const shared = this.#grids.get(key);
			if (shared) return { archive, partial: false, grid: shared };
			const frame = reliefFrame(tile);
			const wanted = squaresFor(frame);
			const files = await this.#files(wanted, signal);
			signal.throwIfAborted();
			if (archive !== this.#archive()) continue;
			// A concurrent request for the other representation may have
			// completed while this reader was waiting for the same squares.
			const finished = this.#grids.get(key);
			if (finished) return { archive, partial: false, grid: finished };
			const partial = files.size !== wanted.length;
			// A sea tile or an entirely missing tile needs no image.
			if (![...files.values()].some(Boolean)) return { archive, partial };
			const { side, width, margin, metersPerSample } = frame;
			const heights = fineSlopes(sampledHeights(frame, files), frame.across, frame.down);
			const broad = broadSlopes(heights, width);
			const grid = { tile, side, width, margin, metersPerSample, heights, broad };
			// Keep at most twelve complete native grids for the other consumer
			// (shading or 3D). Higher zooms are needed only for drawing labels.
			if (!partial && tile.zoom <= 14) {
				this.#grids.set(key, grid);
				if (this.#grids.size > 12) this.#grids.delete(this.#grids.keys().next().value ?? key);
			}
			return { archive, partial, grid };
		}
		return { partial: true };
	}

	async #files(wanted: SquareTile[], signal: AbortSignal) {
		const cache = this.#cache;
		const have = wanted.map((tile) => this.#hit(cache, squareId(tile)));
		const missing = wanted.filter((_, i) => !have[i]);
		const answers = await this.#source.squares.squares('elevation', missing, signal);
		signal.throwIfAborted();
		const files = new Map<number, ReadSquare>();
		const fresh = new Map(missing.map((tile, i) => [squareId(tile), answers[i]]));
		await Promise.all(
			wanted.map(async (tile, i) => {
				const key = squareId(tile);
				const file = await (have[i] ?? this.#read(cache, tile, fresh.get(key)));
				if (file !== undefined) files.set(key, file);
			})
		);
		return files;
	}

	#hit(cache: Cache, key: number) {
		const existing = cache.get(key);
		if (existing) {
			cache.delete(key);
			cache.set(key, existing);
		}
		return existing;
	}

	#read(cache: Cache, tile: SquareTile, outcome?: SquareOutcome) {
		const key = squareId(tile);
		const hit = this.#hit(cache, key);
		if (hit || !outcome) return hit;
		const read = decodeSquare(tile.y, outcome, this.#source.inflate);
		cache.set(key, read);
		if (cache.size > MAX_SQUARES) cache.delete(cache.keys().next().value ?? key);
		void read.then((file) => {
			if (file === undefined && cache.get(key) === read) cache.delete(key);
		});
		return read;
	}
}
