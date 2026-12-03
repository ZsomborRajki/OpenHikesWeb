//
// The trail graph's regions a router has read, kept decoded in memory, as
// the iOS app keeps the ones it routes over (OverpassTrailGraphProvider.swift:
// 91-132, 186-208; TrailGraphSquareLibrary.swift:109).
//
// A drawn trail asks for the same regions leg after leg: twenty stops in one
// valley are nineteen questions about one or two squares. Each square is
// fetched and decoded once, and kept among the last 64 used; the browser's
// cache keeps its bytes for a day besides. A square that could not be read
// is not asked for again for a minute, so the next leg is answered at once,
// and the server is not asked once a leg. The app's minute is spent asking
// Overpass instead; the site has nothing else to ask, so the hiker's own Try
// Again asks the server again at once (`forgetFailures`).
//
// What a corridor is given is the app's: every region its points fall in is
// fetched, the first 24 of them, and then the graph of every region held
// that any point falls in, to be merged at the nodes they share (`graphOf`).
// The app fetches them one after another; these go out together, which the
// square source holds to eight at a time. A region that could not be read
// leaves its ground out, and says so.
//

import type { Coordinate } from '#lib/general/geodesy.ts';
import type { Inflate } from '#lib/tiles/packed-bytes.ts';
import type { SquareSource } from '#lib/tiles/square-source.ts';
import {
	regionBounds,
	regionOf,
	regionsCovering,
	type TrailGraphRegion
} from './trail-graph-grid.ts';
import { readTrailGraphSquare } from './trail-graph-square-file.ts';
import { EMPTY_TRAIL_GRAPH, mergedGraph, regionGraph, type TrailGraph } from './trail-graph.ts';

/** Where a library's squares come from, how they are unpacked, and what time it is. */
export interface TrailRegionSquares {
	readonly squares: SquareSource;
	readonly inflate: Inflate;
	/** Milliseconds since the epoch: what a failed square's minute is counted on. */
	readonly now: () => number;
}

/** The regions held under some points: what their graph is merged from. */
export interface HeldRegions {
	/** The graph of each held region a point falls in, by region. */
	readonly graphs: readonly TrailGraph[];
	/**
	 * Names the regions, as they were read: the same key is the same graphs,
	 * and a region read again since is another key.
	 */
	readonly key: string;
}

/** The regions a corridor was given. */
export interface AssembledRegions extends HeldRegions {
	/** Whether a region the corridor needed could not be read. */
	readonly isMissingRegion: boolean;
}

/** How many decoded regions are kept (OverpassTrailGraphProvider.swift:186). */
const HELD_REGIONS = 64;
/** How long a square that could not be read is left alone (HikingRouteSquares.swift:81). */
const RETRY_AFTER_MILLISECONDS = 60_000;

/** A region read, with the read it came from, so a region read again is a different graph. */
interface HeldRegion {
	readonly graph: TrailGraph;
	readonly read: number;
}

export class TrailRegionLibrary {
	readonly #squares: TrailRegionSquares;
	/** By `regionKey`, the least recently used first. */
	readonly #held = new Map<string, HeldRegion>();
	/** When each square that could not be read last failed. */
	readonly #failed = new Map<string, number>();
	#reads = 0;

	constructor(squares: TrailRegionSquares) {
		this.#squares = squares;
	}

	/**
	 * The graph around `corridor`, its regions fetched where they are not
	 * held. `null` when it was given up on through `signal`.
	 */
	async assemble(
		corridor: readonly Coordinate[],
		signal?: AbortSignal
	): Promise<AssembledRegions | null> {
		const outcomes = await Promise.all(
			regionsCovering(corridor).regions.map((region) => this.#fetch(region, signal))
		);
		if (signal?.aborted === true) return null;
		return { ...this.held(corridor), isMissingRegion: outcomes.includes(false) };
	}

	/** Every held region a point of `coordinates` falls in. Fetches nothing. */
	held(coordinates: readonly Coordinate[]): HeldRegions {
		const keys = new Set<string>();
		for (const coordinate of coordinates) {
			const region = regionOf(coordinate);
			if (region !== null) keys.add(regionKey(region));
		}
		const found = [...keys].sort().flatMap((key) => {
			const held = this.#held.get(key);
			return held === undefined ? [] : [{ key, held }];
		});
		return {
			graphs: found.map(({ held }) => held.graph),
			key: found.map(({ key, held }) => `${key}#${String(held.read)}`).join(' ')
		};
	}

	/** Asks again for every square that could not be read, the next time it is wanted, however recently it failed. */
	forgetFailures(): void {
		this.#failed.clear();
	}

	/** Whether `region` is held once this returns: read now, or before. */
	async #fetch(region: TrailGraphRegion, signal: AbortSignal | undefined): Promise<boolean> {
		const key = regionKey(region);
		const held = this.#held.get(key);
		if (held !== undefined) {
			this.#hold(key, held);
			return true;
		}
		const failed = this.#failed.get(key);
		if (failed !== undefined && this.#squares.now() - failed < RETRY_AFTER_MILLISECONDS)
			return false;
		const graph = await this.#read(region, signal);
		// Given up on is not failed: the square may come at once when asked again.
		if (signal?.aborted === true) return false;
		if (graph === null) {
			this.#failed.set(key, this.#squares.now());
			return false;
		}
		this.#failed.delete(key);
		this.#reads += 1;
		this.#hold(key, { graph, read: this.#reads });
		return true;
	}

	async #read(
		region: TrailGraphRegion,
		signal: AbortSignal | undefined
	): Promise<TrailGraph | null> {
		const outcome = await this.#squares.squares.square('routing', region, signal);
		if (outcome.status === 'absent') return EMPTY_TRAIL_GRAPH;
		if (outcome.status === 'unavailable') return null;
		const read = await readTrailGraphSquare(outcome.file, this.#squares.inflate);
		return read.ok ? regionGraph(read.square, regionBounds(region)) : null;
	}

	/** Keeps `region` as the one used last, letting go of the one used longest ago past 64. */
	#hold(key: string, region: HeldRegion): void {
		this.#held.delete(key);
		this.#held.set(key, region);
		for (const oldest of this.#held.keys()) {
			if (this.#held.size <= HELD_REGIONS) break;
			this.#held.delete(oldest);
		}
	}
}

function regionKey({ x, y }: TrailGraphRegion): string {
	return `${String(x)}/${String(y)}`;
}

/** One graph of `graphs`: the one itself, or all of them merged at the nodes they share. */
export function graphOf(graphs: readonly TrailGraph[]): TrailGraph {
	if (graphs.length === 0) return EMPTY_TRAIL_GRAPH;
	return graphs.length === 1 ? (graphs[0] ?? EMPTY_TRAIL_GRAPH) : mergedGraph(graphs);
}
