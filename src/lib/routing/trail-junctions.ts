//
// Where a line passes the junctions of OpenStreetMap's trails, as the iOS
// app finds them (TrailJunctionFinder.passDistances, TrailJunctionFinder.swift:
// 126-204): what a pull on the line in Edit Route is bounded by, because a
// fork is where a line could have gone another way.
//
// A junction is a node three trails or more leave; roads are not asked
// about. A recorded line wanders a few meters either side of the path, so a
// node counts where the line passes within 15 m of it, and the line's
// passes by one node closer than 30 m along it are one pass. A paused leg
// is no ground walked, and passes nothing.
//

import { shortestLongitudeDelta, type Coordinate } from '#lib/general/geodesy.ts';
import { projectOntoSegment } from './trail-graph-index.ts';
import type { TrailGraph } from './trail-graph.ts';
import { isTrail } from './trail-highway.ts';

/** How close the line must pass a node for the node to be on it (TrailJunctionFinder.swift:49). */
const NODE_REACH_METERS = 15;
/** Passes by one node closer than this along the line are one (TrailJunctionFinder.swift:73). */
const PASS_MERGE_METERS = 30;
/** How many trails leave a junction (TrailJunctionFinder.swift:80). */
const JUNCTION_DEGREE = 3;
/** The grid the junctions are filed in, in degrees: about fifty meters of latitude (TrailJunctionFinder.swift:84). */
const CELL_DEGREES = 0.0005;
/** Most cells one leg searches: a longer leg is a straight line across a gap (TrailJunctionFinder.swift:88). */
const MAXIMUM_CELLS_PER_LEG = 4096;
/** A floor on a degree of longitude's share of a degree of latitude, near a pole (TrailJunctionFinder.swift:91). */
const MINIMUM_LONGITUDE_SCALE = 0.01;
/** The meters in a degree of latitude the app pads with (HikeSupportingTypes.swift:313). */
const METERS_PER_DEGREE_LATITUDE = 111_320;
const COLUMNS_AROUND = Math.round(360 / CELL_DEGREES);

interface Hit {
	readonly along: number;
	readonly offset: number;
}

/**
 * How far along the line through `coordinates` each pass by a junction of
 * `graph` is, in order.
 *
 * @param distances how far along the line each point is, a paused leg adding nothing.
 */
export function junctionPasses(
	coordinates: readonly Coordinate[],
	distances: readonly number[],
	graph: TrailGraph
): number[] {
	const junctions = new JunctionGrid(graph);
	const hits = new Map<number, Hit[]>();
	for (let index = 0; index + 1 < coordinates.length; index++) {
		const [start, end] = [coordinates[index], coordinates[index + 1]];
		const length = (distances[index + 1] ?? 0) - (distances[index] ?? 0);
		if (start === undefined || end === undefined || !(length > 0)) continue;
		for (const node of junctions.near(start, end)) {
			const { fraction, offRouteMeters } = projectOntoSegment(node, start, end);
			if (!(offRouteMeters <= NODE_REACH_METERS)) continue;
			const along = (distances[index] ?? 0) + fraction * length;
			const nodeHits = hits.get(node.id) ?? [];
			nodeHits.push({ along, offset: offRouteMeters });
			hits.set(node.id, nodeHits);
		}
	}
	return [...hits.values()].flatMap(passesOf).sort((one, other) => one - other);
}

/** Where along the line each pass in `hits`, one node's, is: at its nearest hit. */
function passesOf(hits: readonly Hit[]): number[] {
	const passes: number[] = [];
	let closest: Hit | null = null;
	let lastAlong = -Infinity;
	for (const hit of hits.toSorted((one, other) => one.along - other.along)) {
		if (hit.along - lastAlong > PASS_MERGE_METERS && closest !== null) {
			passes.push(closest.along);
			closest = null;
		}
		if (closest === null || hit.offset < closest.offset) closest = hit;
		lastAlong = hit.along;
	}
	if (closest !== null) passes.push(closest.along);
	return passes;
}

type JunctionNode = TrailGraph['nodes'][number];

/** The junction nodes of a graph, filed in a grid (TrailJunctionFinder.swift:262-367). */
class JunctionGrid {
	readonly #cells = new Map<string, JunctionNode[]>();

	constructor(graph: TrailGraph) {
		const neighbors = new Map<number, Set<number>>();
		const join = (from: number, to: number) => {
			const known = neighbors.get(from) ?? new Set<number>();
			known.add(to);
			neighbors.set(from, known);
		};
		for (const edge of graph.edges) {
			if (!isTrail(edge.highway) || edge.fromNodeId === edge.toNodeId) continue;
			join(edge.fromNodeId, edge.toNodeId);
			join(edge.toNodeId, edge.fromNodeId);
		}
		for (const node of graph.nodes) {
			if ((neighbors.get(node.id)?.size ?? 0) < JUNCTION_DEGREE) continue;
			const key = cellKey(rowOf(node.latitude), wrapped(columnOf(node.longitude)));
			const filed = this.#cells.get(key) ?? [];
			filed.push(node);
			this.#cells.set(key, filed);
		}
	}

	/** The junctions in the cells a leg from `start` to `end`, widened by 15 m, overlaps. */
	near(start: Coordinate, end: Coordinate): JunctionNode[] {
		if (this.#cells.size === 0) return [];
		const latitudeReach = NODE_REACH_METERS / METERS_PER_DEGREE_LATITUDE;
		const longitudeReach =
			NODE_REACH_METERS /
			Math.max(
				METERS_PER_DEGREE_LATITUDE * Math.cos((start.latitude * Math.PI) / 180),
				MINIMUM_LONGITUDE_SCALE * METERS_PER_DEGREE_LATITUDE
			);
		// The leg's span the short way round: its columns run on past ±180° and are wrapped back.
		const span = shortestLongitudeDelta(end.longitude - start.longitude);
		const [lowRow, highRow] = [
			rowOf(Math.min(start.latitude, end.latitude) - latitudeReach),
			rowOf(Math.max(start.latitude, end.latitude) + latitudeReach)
		];
		const [lowColumn, highColumn] = [
			columnOf(start.longitude + Math.min(span, 0) - longitudeReach),
			columnOf(start.longitude + Math.max(span, 0) + longitudeReach)
		];
		if ((highRow - lowRow + 1) * (highColumn - lowColumn + 1) > MAXIMUM_CELLS_PER_LEG) return [];
		const found: JunctionNode[] = [];
		for (let row = lowRow; row <= highRow; row++) {
			for (let column = lowColumn; column <= highColumn; column++) {
				found.push(...(this.#cells.get(cellKey(row, wrapped(column))) ?? []));
			}
		}
		return found;
	}
}

function rowOf(latitude: number): number {
	return Math.floor(latitude / CELL_DEGREES);
}

function columnOf(longitude: number): number {
	return Math.floor(longitude / CELL_DEGREES);
}

/** `column` counted round the world into the columns a longitude in -180…180 is filed under. */
function wrapped(column: number): number {
	const half = COLUMNS_AROUND / 2;
	return ((((column + half) % COLUMNS_AROUND) + COLUMNS_AROUND) % COLUMNS_AROUND) - half;
}

function cellKey(row: number, column: number): string {
	return `${String(row)},${String(column)}`;
}
