//
// OpenStreetMap's walking graph, as the iOS app keeps it (TrailGraph.swift):
// every way split at every node, so ways that share a node meet there, each
// piece an edge named by its way and its place along it.
//
// A region's graph is read out of its square as the app reads it
// (TrailGraphSquareLibrary.swift:395-434): a way is read only if one of its
// steps crosses the region, and then whole, and a step between two nodes on
// one point is kept, because a square's millionths of a degree can put two
// nodes a few centimetres apart on one point, and leaving the step out would
// cut the trail in two there.
//

import {
	distanceMeters,
	isRepresentable,
	type Bounds,
	type Coordinate
} from '#lib/general/geodesy.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import { stepTouches } from './trail-graph-grid.ts';
import type { TrailGraphSquareFile, TrailTags } from './trail-graph-square-file.ts';

interface TrailGraphNode extends Coordinate {
	readonly id: number;
}

/** One step of a way, from one of its nodes to the next. */
export interface TrailGraphEdge {
	readonly wayId: number;
	/** Which step of the way it is, counting from 0, steps left out included. */
	readonly segmentIndex: number;
	readonly fromNodeId: number;
	readonly toNodeId: number;
	readonly lengthMeters: number;
	/** OpenStreetMap's `highway`: a trail, or a road joining trails (`trail-highway.ts`). */
	readonly highway: string;
	/** The way's tags, the same object for every edge of it. */
	readonly tags: TrailTags;
}

/** Nodes by id, and edges by way and then by their place along it: the one order every graph is in. */
export interface TrailGraph {
	readonly nodes: readonly TrailGraphNode[];
	readonly edges: readonly TrailGraphEdge[];
}

export const EMPTY_TRAIL_GRAPH: TrailGraph = { nodes: [], edges: [] };

/** Whether `graph` has nothing to walk on (TrailGraph.swift:102-104). */
export function isEmptyGraph(graph: TrailGraph): boolean {
	return graph.nodes.length === 0 || graph.edges.length === 0;
}

/** The graph of every way of `square` that crosses `bounds`, whole. */
export function regionGraph(square: TrailGraphSquareFile, bounds: Bounds): TrailGraph {
	const scale = square.coordinateScale;
	const nodes = new Map<number, TrailGraphNode>();
	const edges: TrailGraphEdge[] = [];
	for (const way of square.ways) {
		const points = way.nodes.map(({ id, latitude, longitude }): TrailGraphNode => ({
			id,
			latitude: latitude / scale,
			longitude: longitude / scale
		}));
		if (!crossesAnywhere(points, bounds)) continue;
		let segmentIndex = 0;
		for (const [from, to] of adjacentPairs(points)) {
			const lengthMeters = distanceMeters(from, to);
			if (
				from.id !== to.id &&
				isRepresentable(from) &&
				isRepresentable(to) &&
				Number.isFinite(lengthMeters)
			) {
				nodes.set(from.id, from);
				nodes.set(to.id, to);
				const { id: wayId, highway, tags } = way;
				edges.push({
					wayId,
					segmentIndex,
					fromNodeId: from.id,
					toNodeId: to.id,
					lengthMeters,
					highway,
					tags
				});
			}
			segmentIndex += 1;
		}
	}
	return sortedGraph(nodes.values(), edges);
}

/**
 * Every node and edge of `graphs`, each once: where two hold the same id, the
 * later one's (TrailGraph.swift:108-112). A way is read whole into each region
 * it crosses, so the copies are the same.
 */
export function mergedGraph(graphs: readonly TrailGraph[]): TrailGraph {
	const nodes = new Map<number, TrailGraphNode>();
	const edges = new Map<string, TrailGraphEdge>();
	for (const graph of graphs) {
		for (const node of graph.nodes) nodes.set(node.id, node);
		for (const edge of graph.edges)
			edges.set(`${String(edge.wayId)}:${String(edge.segmentIndex)}`, edge);
	}
	return sortedGraph(nodes.values(), edges.values());
}

function crossesAnywhere(points: readonly Coordinate[], bounds: Bounds): boolean {
	for (const [from, to] of adjacentPairs(points)) {
		if (stepTouches(from, to, bounds)) return true;
	}
	return false;
}

function sortedGraph(nodes: Iterable<TrailGraphNode>, edges: Iterable<TrailGraphEdge>): TrailGraph {
	return {
		nodes: [...nodes].sort((first, second) => first.id - second.id),
		edges: [...edges].sort(
			(first, second) => first.wayId - second.wayId || first.segmentIndex - second.segmentIndex
		)
	};
}
