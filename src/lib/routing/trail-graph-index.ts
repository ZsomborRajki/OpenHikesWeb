//
// The edges of one network of a trail graph, indexed by where they are, and
// where a point lands on them, as the iOS app finds it
// (TrailMatcherGraphIndex.swift, +Projection.swift, +EdgeGrid.swift).
//
// A point is projected onto an edge in the point's own tangent plane, so the
// distance is exact where it matters (RouteGeometry.project). The grid only
// narrows which edges are projected: any grid gives the same answers. The
// app files an edge under the cell of its midpoint and searches as far as
// its longest edge reaches; this files an edge under every 200 m cell its box
// reaches, so a search reads only the cells around the point, and a line of
// 150,000 points over a dense valley stays a fraction of a second.
//
// Two edges at exactly one distance are told apart by their order in the
// graph, by way and then by place along it, where the app takes whichever
// its grid met first.
//

import {
	EARTH_RADIUS_METERS,
	shortestLongitudeDelta,
	type Coordinate
} from '#lib/general/geodesy.ts';
import type { TrailGraph, TrailGraphEdge } from './trail-graph.ts';
import { isTrail, walkingCost } from './trail-highway.ts';

/**
 * Which edges an index holds: the trails alone, which a walk is measured
 * against, or every way, the roads joining trails costed higher, which a
 * route is drawn over.
 */
export type TrailNetwork = 'trails' | 'walking';

/** Where a point lands on an edge: how far along it, from 0 to 1, and how far from the point. */
export interface EdgeProjection {
	readonly fraction: number;
	readonly offRouteMeters: number;
}

/** A way a search leans towards, unless another is more than `meters` closer. */
export interface WayPreference {
	readonly wayId: number;
	readonly meters: number;
}

const CELL_METERS = 200;
/** An edge whose box reaches more cells than this is read by every search instead. */
const MAXIMUM_CELLS_PER_EDGE = 64;
/** Room for rounding at a search's edge. */
const MARGIN_METERS = 1;
/** Cells as far as this from the grid's origin are past any graph on Earth. */
const CELL_LIMIT = 2 ** 20;

export class TrailGraphIndex {
	/** The network's edges, in the graph's order. An edge is named by its place here. */
	readonly edges: readonly TrailGraphEdge[];
	readonly #network: TrailNetwork;
	readonly #ends: Float64Array;
	readonly #grid: EdgeGrid;

	constructor(graph: TrailGraph, network: TrailNetwork = 'trails') {
		const places = new Map(graph.nodes.map((node) => [node.id, node]));
		const edges: TrailGraphEdge[] = [];
		const ends: number[] = [];
		for (const edge of graph.edges) {
			const from = places.get(edge.fromNodeId);
			const to = places.get(edge.toNodeId);
			if (from === undefined || to === undefined) continue;
			if (network === 'trails' && !isTrail(edge.highway)) continue;
			edges.push(edge);
			ends.push(from.latitude, from.longitude, to.latitude, to.longitude);
		}
		this.edges = edges;
		this.#network = network;
		this.#ends = Float64Array.from(ends);
		this.#grid = new EdgeGrid(this.#ends);
	}

	/** What a meter of edge `index` costs a route: 1 on a trail, more on a road of a walking network. */
	weight(index: number): number {
		const edge = this.edges[index];
		return this.#network === 'walking' && edge !== undefined ? walkingCost(edge.highway) : 1;
	}

	/** Calls `body` with `point`'s projection onto every edge within `radiusMeters` of it, in no order. */
	forEachProjection(
		point: Coordinate,
		radiusMeters: number,
		body: (index: number, projection: EdgeProjection) => void
	): void {
		const cosine = cosineOf(point.latitude);
		this.#grid.forEachEdge(point, radiusMeters, (index) => {
			this.#project(point, cosine, index);
			const [fraction = 0, offRouteMeters = Infinity] = LANDED;
			if (offRouteMeters <= radiusMeters) body(index, { fraction, offRouteMeters });
		});
	}

	/**
	 * The edge nearest `point` within `radiusMeters`, or `null` for none. With
	 * `preferring`, the nearest edge of that way unless another way is more
	 * than its meters nearer still (TrailBreakdown.swift:340-365).
	 */
	nearestEdge(point: Coordinate, radiusMeters: number, preferring?: WayPreference): number | null {
		const cosine = cosineOf(point.latitude);
		let best: Candidate | null = null;
		let preferred: Candidate | null = null;
		this.#grid.forEachEdge(point, radiusMeters, (index) => {
			this.#project(point, cosine, index);
			const offRouteMeters = LANDED[1] ?? Infinity;
			if (offRouteMeters > radiusMeters) return;
			if (isNearer(index, offRouteMeters, best)) best = { index, offRouteMeters };
			if (
				this.edges[index]?.wayId === preferring?.wayId &&
				isNearer(index, offRouteMeters, preferred)
			) {
				preferred = { index, offRouteMeters };
			}
		});
		return pick(best, preferred, preferring?.meters ?? 0);
	}

	/** Projects `point` onto edge `index`, into `LANDED`. */
	#project(point: Coordinate, cosine: number, index: number): void {
		land(point, cosine, this.#ends, index * 4);
	}
}

interface Candidate {
	readonly index: number;
	readonly offRouteMeters: number;
}

function isNearer(index: number, offRouteMeters: number, held: Candidate | null): boolean {
	return (
		held === null ||
		offRouteMeters < held.offRouteMeters ||
		(offRouteMeters === held.offRouteMeters && index < held.index)
	);
}

function pick(best: Candidate | null, preferred: Candidate | null, slack: number): number | null {
	if (best === null) return null;
	if (preferred !== null && preferred.offRouteMeters <= best.offRouteMeters + slack) {
		return preferred.index;
	}
	return best.index;
}

/**
 * Where `point` lands on the segment from `start` to `end`, in `point`'s own
 * tangent plane (HikeSupportingTypes.swift:351-440). A segment that runs more
 * than half a turn east or west is taken the short way, so a trail across
 * the antimeridian is not read as underfoot half a world away.
 */
export function projectOntoSegment(
	point: Coordinate,
	start: Coordinate,
	end: Coordinate
): EdgeProjection {
	const ends = Float64Array.of(start.latitude, start.longitude, end.latitude, end.longitude);
	land(point, cosineOf(point.latitude), ends, 0);
	return { fraction: LANDED[0] ?? 0, offRouteMeters: LANDED[1] ?? Infinity };
}

/**
 * Where the last projection landed: the fraction along its segment, and the
 * meters off it. Written in place, because a long line projects millions of
 * times, and read at once.
 */
const LANDED = new Float64Array(2);

/**
 * The projection itself, in the app's own arithmetic, into `LANDED`: onto the
 * segment whose ends are the four numbers of `ends` from `at`, the start's
 * latitude and longitude, then the end's.
 */
function land(point: Coordinate, cosine: number, ends: Float64Array, at: number): void {
	const startX = east((ends[at + 1] ?? 0) - point.longitude, cosine);
	const startY = north((ends[at] ?? 0) - point.latitude);
	const endX = east((ends[at + 3] ?? 0) - point.longitude, cosine);
	const endY = north((ends[at + 2] ?? 0) - point.latitude);
	const halfTurn = Math.PI * EARTH_RADIUS_METERS * cosine;
	let dx = endX - startX;
	if (dx > halfTurn) dx -= 2 * halfTurn;
	else if (dx < -halfTurn) dx += 2 * halfTurn;
	const dy = endY - startY;
	const lengthSquared = dx * dx + dy * dy;
	const fraction =
		lengthSquared > 0 ? Math.min(Math.max(-(startX * dx + startY * dy) / lengthSquared, 0), 1) : 0;
	LANDED[0] = fraction;
	LANDED[1] = Math.hypot(startX + fraction * dx, startY + fraction * dy);
}

/** Meters east on a plane whose east is scaled by `cosine` (RouteGeometry.localOffset). */
function east(longitudeDelta: number, cosine: number): number {
	return ((shortestLongitudeDelta(longitudeDelta) * Math.PI) / 180) * EARTH_RADIUS_METERS * cosine;
}

function north(latitudeDelta: number): number {
	return ((latitudeDelta * Math.PI) / 180) * EARTH_RADIUS_METERS;
}

function cosineOf(latitude: number): number {
	return Math.cos((latitude * Math.PI) / 180);
}

/**
 * Edges by the 200 m cells of a plane tangent at the first edge's start that
 * their boxes reach. The plane's east is scaled at the origin's latitude, so
 * a search further from the equator than the origin reads a wider strip.
 */
class EdgeGrid {
	readonly #origin: Coordinate;
	readonly #originCosine: number;
	readonly #cells = new Map<number, number[]>();
	readonly #alwaysRead: number[] = [];
	/** The search each edge was last read in, so one in several cells is read once a search. */
	readonly #readIn: Float64Array;
	#search = 0;

	constructor(ends: Float64Array) {
		this.#origin = { latitude: ends[0] ?? 0, longitude: ends[1] ?? 0 };
		this.#originCosine = cosineOf(this.#origin.latitude);
		const count = ends.length / 4;
		this.#readIn = new Float64Array(count);
		for (let index = 0; index < count; index += 1) {
			const at = index * 4;
			const [startX, startY] = this.#plane(ends[at] ?? 0, ends[at + 1] ?? 0);
			const [endX, endY] = this.#plane(ends[at + 2] ?? 0, ends[at + 3] ?? 0);
			const columns = cellRange(Math.min(startX, endX), Math.max(startX, endX));
			const rows = cellRange(Math.min(startY, endY), Math.max(startY, endY));
			if (columns === null || rows === null || cellCount(columns, rows) > MAXIMUM_CELLS_PER_EDGE) {
				this.#alwaysRead.push(index);
			} else {
				this.#file(index, columns, rows);
			}
		}
	}

	forEachEdge(point: Coordinate, radiusMeters: number, body: (index: number) => void): void {
		for (const index of this.#alwaysRead) body(index);
		if (this.#cells.size === 0) return;
		this.#search += 1;
		const [x, y] = this.#plane(point.latitude, point.longitude);
		const pointCosine = cosineOf(point.latitude);
		const stretch = pointCosine > 0 ? Math.max(this.#originCosine / pointCosine, 1) : Infinity;
		const reachX = radiusMeters * stretch + MARGIN_METERS;
		const reachY = radiusMeters + MARGIN_METERS;
		const columns = cellRange(x - reachX, x + reachX);
		const rows = cellRange(y - reachY, y + reachY);
		if (columns === null || rows === null) {
			for (const bucket of this.#cells.values()) this.#read(bucket, body);
			return;
		}
		for (let column = columns[0]; column <= columns[1]; column += 1) {
			for (let row = rows[0]; row <= rows[1]; row += 1) {
				const bucket = this.#cells.get(cellKey(column, row));
				if (bucket !== undefined) this.#read(bucket, body);
			}
		}
	}

	/** Each edge of `bucket` not yet read in this search. */
	#read(bucket: readonly number[], body: (index: number) => void): void {
		const search = this.#search;
		for (const index of bucket) {
			if (this.#readIn[index] === search) continue;
			this.#readIn[index] = search;
			body(index);
		}
	}

	#file(index: number, columns: readonly [number, number], rows: readonly [number, number]): void {
		for (let column = columns[0]; column <= columns[1]; column += 1) {
			for (let row = rows[0]; row <= rows[1]; row += 1) {
				const key = cellKey(column, row);
				const bucket = this.#cells.get(key);
				if (bucket === undefined) this.#cells.set(key, [index]);
				else bucket.push(index);
			}
		}
	}

	/** A point on the grid's plane, in meters east and north of its origin. */
	#plane(latitude: number, longitude: number): [number, number] {
		return [
			east(longitude - this.#origin.longitude, this.#originCosine),
			north(latitude - this.#origin.latitude)
		];
	}
}

/** The cells a stretch of the plane reaches, or `null` for one no cell can hold. */
function cellRange(from: number, to: number): [number, number] | null {
	const first = Math.floor(from / CELL_METERS);
	const last = Math.floor(to / CELL_METERS);
	if (!Number.isFinite(first) || !Number.isFinite(last)) return null;
	if (Math.abs(first) >= CELL_LIMIT || Math.abs(last) >= CELL_LIMIT) return null;
	return [first, last];
}

function cellCount(columns: readonly [number, number], rows: readonly [number, number]): number {
	return (columns[1] - columns[0] + 1) * (rows[1] - rows[0] + 1);
}

function cellKey(column: number, row: number): number {
	return (column + CELL_LIMIT) * 2 * CELL_LIMIT + (row + CELL_LIMIT);
}
