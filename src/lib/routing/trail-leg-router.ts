//
// One leg of a drawn trail made to follow OpenStreetMap's paths, as the iOS
// app routes a hiking leg (TrailLegRouter.swift): over the trail graph of the
// regions along the straight line between its ends, from where each end
// lands on the nearest path to where the other does.
//
// The taps never move. A drawn shape starts at the point the hiker put down
// and ends at the other, or within 5 cm of it, with a short connector to the
// path at either end; a point with no path within 100 m leaves the leg
// straight: a stop in a trackless corrie does not quietly take a route
// through the next valley. Beside the way drawn, up to two others are
// offered (`trail-leg-paths.ts`).
//
// Every answer is a line to draw. A leg the graph cannot join is straight and
// says why; a leg a region could not be read for is straight and refused,
// which asking again can change, so a refusal is never kept. Every other
// answer is kept by the leg's exact ends, the last 256 of them, and so is the
// index of the graph the last leg was routed over, while the next leg's
// regions are the same.
//

import { distanceMeters, pathLengthMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { boundedTitle } from '#lib/general/bounded-text.ts';
import { legCorridor } from './trail-graph-corridor.ts';
import { projectOntoSegment } from './trail-graph-index.ts';
import { isEmptyGraph, type TrailGraph, type TrailGraphEdge } from './trail-graph.ts';
import {
	graphOf,
	TrailRegionLibrary,
	type HeldRegions,
	type TrailRegionSquares
} from './trail-region-library.ts';
import { alternativesTo, cheapestPath } from './trail-leg-paths.ts';
import { TrailRoutingIndex, type NodePath, type SnapPoint } from './trail-routing-index.ts';

/** The two ends of a leg: what a leg is asked about, and known by, exactly. */
export interface TrailLegEnds {
	readonly start: Coordinate;
	readonly end: Coordinate;
}

/**
 * Why a leg follows no path:
 * - `noPathBetween`: an end is more than 100 m from any path, or no path
 *   joins them within the leg's budget.
 * - `tooFarApart`: the ends are more than 20 km apart, too far to ask about.
 */
export type LegGap = 'noPathBetween' | 'tooFarApart';

/**
 * What a router said of a leg:
 * - `snapped`: it follows mapped paths.
 * - `unmapped`: it is straight, for the reason `gap` gives. Settled.
 * - `refused`: it is straight because a region could not be read. Asking
 *   again can change that.
 */
export type SettledSnap =
	| { readonly status: 'snapped' }
	| { readonly status: 'unmapped'; readonly gap: LegGap }
	| { readonly status: 'refused' };

/** One way from a leg's start to its end, both included, and its length along the ground. */
export interface LegPath {
	readonly coordinates: readonly Coordinate[];
	readonly distanceMeters: number;
}

/** A router's answer about a leg: the way it draws, and the others it found, best first. */
export interface LegRoute extends LegPath {
	readonly snap: SettledSnap;
	readonly alternatives: readonly LegPath[];
}

/** What a drawing asks of a router. */
export interface TrailLegRouting {
	/**
	 * The way a leg takes. Never rejects: `null` only when it was given up on
	 * through `signal`, which is no answer and no failure.
	 */
	route(ends: TrailLegEnds, signal?: AbortSignal): Promise<LegRoute | null>;
	/**
	 * The name of the way under `point`, from the regions already read: the
	 * hiking route it is part of, or its own. `null` where none is known.
	 */
	trailName(point: Coordinate): string | null;
	/**
	 * The trail graph around `coordinates`, from the regions already read
	 * and nothing else: what a drawn line's legs were routed over, as the app
	 * grades a drawing from its cache alone. `null` where a region the points
	 * fall in is not held: a graph with ground missing would count its trails
	 * as none.
	 */
	graphAround(coordinates: readonly Coordinate[]): TrailGraph | null;
}

/** How far from a path a tap still means it (TrailLegRouter.swift:109). */
const SNAP_RADIUS_METERS = 100;
/** How much costlier than the straight line a leg may be, and a little more (TrailLegRouter.swift:126-131). */
const MAXIMUM_DETOUR_FACTOR = 8;
const MINIMUM_DETOUR_ALLOWANCE_METERS = 1000;
/** The longest leg asked about, and the most a leg may cost (TrailLegRouter.swift:142). */
const MAXIMUM_LEG_METERS = 20_000;
/** How many answers are kept (TrailLegMemo.swift:63). */
const ANSWERS_KEPT = 256;
/** Two points of a shape closer than this are one (TrailMatcher.swift:15). */
const DUPLICATE_METERS = 0.05;
/** How far from a named way a stop may stand and be on it (TrailStopGround.swift:83). */
const TRAIL_REACH_METERS = 30;

const SNAPPED: SettledSnap = { status: 'snapped' };
const REFUSED: SettledSnap = { status: 'refused' };
const NO_PATH: SettledSnap = { status: 'unmapped', gap: 'noPathBetween' };
const TOO_FAR: SettledSnap = { status: 'unmapped', gap: 'tooFarApart' };

/** The key a leg's ends are known by: every digit of both, so two ends are one key only if exactly equal. */
export function legKey({ start, end }: TrailLegEnds): string {
	return `${String(start.latitude)},${String(start.longitude)};${String(end.latitude)},${String(end.longitude)}`;
}

/** The straight line between a leg's ends, in `snap`. */
export function straightRoute(ends: TrailLegEnds, snap: SettledSnap): LegRoute {
	return {
		coordinates: [ends.start, ends.end],
		distanceMeters: distanceMeters(ends.start, ends.end),
		snap,
		alternatives: []
	};
}

export class TrailLegRouter implements TrailLegRouting {
	readonly #regions: TrailRegionLibrary;
	/** By `legKey`, the oldest first. */
	readonly #answers = new Map<string, LegRoute>();
	#built: { readonly key: string; readonly index: TrailRoutingIndex } | null = null;
	#indexesBuilt = 0;

	constructor(squares: TrailRegionSquares) {
		this.#regions = new TrailRegionLibrary(squares);
	}

	/** How many indexes this router has built: a suite's one view of keeping one (TrailLegRouter.swift:188-194). */
	get indexesBuilt(): number {
		return this.#indexesBuilt;
	}

	async route(ends: TrailLegEnds, signal?: AbortSignal): Promise<LegRoute | null> {
		const key = legKey(ends);
		const kept = this.#answers.get(key);
		if (kept !== undefined) return kept;
		const answer = await this.#graphRoute(ends, signal);
		if (answer !== null && answer.snap.status !== 'refused') this.#keep(key, answer);
		return answer;
	}

	trailName(point: Coordinate): string | null {
		const [graph] = this.#regions.held([point]).graphs;
		return graph === undefined ? null : boundedTitle(trailNameIn(graph, point));
	}

	graphAround(coordinates: readonly Coordinate[]): TrailGraph | null {
		const held = this.#regions.held(coordinates);
		return held.isWhole ? graphOf(held.graphs) : null;
	}

	async #graphRoute(ends: TrailLegEnds, signal: AbortSignal | undefined): Promise<LegRoute | null> {
		if (distanceMeters(ends.start, ends.end) > MAXIMUM_LEG_METERS)
			return straightRoute(ends, TOO_FAR);
		const regions = await this.#regions.assemble(legCorridor(ends.start, ends.end), signal);
		if (regions === null) return null;
		const route = regions.graphs.every(isEmptyGraph)
			? straightRoute(ends, NO_PATH)
			: routeOver(this.#indexOf(regions), ends);
		// What the regions that came could not join, the one that did not may.
		if (route.snap.status !== 'snapped' && regions.isMissingRegion) {
			return straightRoute(ends, REFUSED);
		}
		return route;
	}

	#indexOf(regions: HeldRegions): TrailRoutingIndex {
		if (this.#built?.key !== regions.key) {
			this.#built = { key: regions.key, index: new TrailRoutingIndex(graphOf(regions.graphs)) };
			this.#indexesBuilt += 1;
		}
		return this.#built.index;
	}

	#keep(key: string, answer: LegRoute): void {
		this.#answers.set(key, answer);
		for (const oldest of this.#answers.keys()) {
			if (this.#answers.size <= ANSWERS_KEPT) break;
			this.#answers.delete(oldest);
		}
	}
}

/** Routes `ends` over `index` (TrailLegRouter.swift:376-397). */
function routeOver(index: TrailRoutingIndex, ends: TrailLegEnds): LegRoute {
	const start = index.snap(ends.start, SNAP_RADIUS_METERS);
	const end = index.snap(ends.end, SNAP_RADIUS_METERS);
	if (start === null || end === null) return straightRoute(ends, NO_PATH);
	// Both ends on one edge: the edge is the way, and there is nothing to offer beside it.
	if (start.edge === end.edge) return routeAlong(shapeOf(null, start, end, ends, index));
	const best = cheapestPath(index, start, end, budgetOf(ends));
	if (best === null) return straightRoute(ends, NO_PATH);
	return routeAlong(
		shapeOf(best.path, start, end, ends, index),
		alternativesTo(best, start, end, index).map((path) => shapeOf(path, start, end, ends, index))
	);
}

/** `drawn` drawn and `others` offered, each measured along itself. */
function routeAlong(
	drawn: readonly Coordinate[],
	others: readonly (readonly Coordinate[])[] = []
): LegRoute {
	return {
		coordinates: drawn,
		distanceMeters: pathLengthMeters(drawn),
		snap: SNAPPED,
		alternatives: others.map((coordinates) => ({
			coordinates,
			distanceMeters: pathLengthMeters(coordinates)
		}))
	};
}

/** A way's whole shape: from the tap, onto the path, along it, and off it to the other tap. */
function shapeOf(
	path: NodePath | null,
	start: SnapPoint,
	end: SnapPoint,
	ends: TrailLegEnds,
	index: TrailRoutingIndex
): Coordinate[] {
	const along = path === null ? [] : index.placesAlong(path);
	return withoutDuplicates([
		ends.start,
		start.coordinate,
		...along.map(({ latitude, longitude }) => ({ latitude, longitude })),
		end.coordinate,
		ends.end
	]);
}

/** `points` without any within 5 cm of the point kept before it (TrailMatcher+Interpolation.swift:49-60). */
function withoutDuplicates(points: readonly Coordinate[]): Coordinate[] {
	const kept: Coordinate[] = [];
	for (const point of points) {
		const previous = kept.at(-1);
		if (previous !== undefined && distanceMeters(previous, point) <= DUPLICATE_METERS) continue;
		kept.push(point);
	}
	return kept;
}

/** How costly a leg may be before it is not the leg drawn: in the network's cost, so stricter on roads. */
function budgetOf(ends: TrailLegEnds): number {
	return Math.min(
		MAXIMUM_LEG_METERS,
		distanceMeters(ends.start, ends.end) * MAXIMUM_DETOUR_FACTOR + MINIMUM_DETOUR_ALLOWANCE_METERS
	);
}

/**
 * The name of the nearest named way within 30 m of `point` in `graph`: the
 * hiking route it belongs to where it has one, its own name otherwise
 * (TrailStopGround.swift:139-154). Of two at one distance, the first in the
 * graph's order.
 */
function trailNameIn(graph: TrailGraph, point: Coordinate): string | null {
	const places = placesOf(graph);
	let best: NamedWay | null = null;
	for (const edge of graph.edges) {
		const way = namedWay(edge, places, point);
		if (
			way !== null &&
			way.meters <= TRAIL_REACH_METERS &&
			way.meters < (best?.meters ?? Infinity)
		) {
			best = way;
		}
	}
	return best?.name ?? null;
}

interface NamedWay {
	readonly name: string;
	readonly meters: number;
}

/** What `edge` is called and how far `point` is from it, or `null` for an edge with no name. */
function namedWay(
	edge: TrailGraphEdge,
	places: ReadonlyMap<number, Coordinate>,
	point: Coordinate
): NamedWay | null {
	const name = edge.tags.hikingRoute ?? edge.tags.name ?? '';
	const from = places.get(edge.fromNodeId);
	const to = places.get(edge.toNodeId);
	if (name === '' || from === undefined || to === undefined) return null;
	return { name, meters: projectOntoSegment(point, from, to).offRouteMeters };
}

/** The nodes of a graph by id, worked out once a graph. */
const PLACES = new WeakMap<TrailGraph, ReadonlyMap<number, Coordinate>>();

function placesOf(graph: TrailGraph): ReadonlyMap<number, Coordinate> {
	let places = PLACES.get(graph);
	if (places === undefined) {
		places = new Map(graph.nodes.map((node) => [node.id, node]));
		PLACES.set(graph, places);
	}
	return places;
}
