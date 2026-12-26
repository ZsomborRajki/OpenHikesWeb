//
// The walking network of a trail graph, ready to route over, as the iOS app
// routes a drawn leg (TrailMatcherGraphIndex.swift, +Routing.swift,
// +Projection.swift): where a point lands on the nearest edge, the two nodes
// it can leave that edge through, and Dijkstra between two nodes.
//
// Every edge is walkable both ways, at its length times what its highway
// costs (`walkingCost`), so a path is taken wherever one goes and a road only
// to reach the next. Dijkstra takes the cheapest node first, and of two at
// one cost the lower id, which is the app's heap order: two equal routes are
// told apart the same way on both.
//
// A shortest path asked with nothing banned is kept by its two nodes, either
// way round, for as long as the index lives: the legs of one drawing share
// their ends, and the alternatives of one leg ask the same corners again.
//

import { interpolate, type Coordinate } from '#lib/general/geodesy.ts';
import { MinHeap } from '#lib/general/min-heap.ts';
import { TrailGraphIndex, projectOntoSegment } from './trail-graph-index.ts';
import type { TrailGraph } from './trail-graph.ts';

/** A way through the graph: its nodes, the edges between them, and what it costs. */
export interface NodePath {
	readonly nodes: readonly number[];
	readonly edges: readonly number[];
	/** In the network's cost: meters, each meter of road costed higher. */
	readonly distance: number;
}

/** Where a point lands on the nearest edge (TrailLegRouter.swift:146-157). */
export interface SnapPoint {
	readonly edge: number;
	readonly coordinate: Coordinate;
	/**
	 * The two nodes the point can leave its edge through, its first node
	 * first, each with what reaching it costs, never below zero
	 * (TrailMatcherGraphIndex+Projection.swift:61-79).
	 */
	readonly endpoints: readonly [Endpoint, Endpoint];
}

/** A node a snapped point can leave its edge through, and what reaching it costs. */
interface Endpoint {
	readonly node: number;
	readonly cost: number;
}

interface Neighbor {
	readonly node: number;
	readonly edge: number;
	readonly cost: number;
}

export class TrailRoutingIndex {
	readonly #index: TrailGraphIndex;
	readonly #places: ReadonlyMap<number, Coordinate>;
	readonly #costs: number[] = [];
	readonly #neighbors = new Map<number, Neighbor[]>();
	readonly #paths = new Map<string, NodePath>();

	constructor(graph: TrailGraph) {
		this.#index = new TrailGraphIndex(graph, 'walking');
		this.#places = new Map(graph.nodes.map((node) => [node.id, node]));
		this.#index.edges.forEach((edge, index) => {
			const cost = edge.lengthMeters * this.#index.weight(index);
			this.#costs.push(cost);
			this.#link(edge.fromNodeId, { node: edge.toNodeId, edge: index, cost });
			this.#link(edge.toNodeId, { node: edge.fromNodeId, edge: index, cost });
		});
	}

	/** Shared with the stroke matcher so it can consider several ways at a junction. */
	get walking(): TrailGraphIndex {
		return this.#index;
	}

	/** What crossing all of edge `edge` costs. */
	cost(edge: number): number {
		return this.#costs[edge] ?? Infinity;
	}

	/** Where each node of `path` is. */
	placesAlong(path: NodePath): Coordinate[] {
		return path.nodes.flatMap((node) => this.#places.get(node) ?? []);
	}

	/**
	 * Where `point` lands on the nearest edge within `radiusMeters`, or `null`
	 * for none. Of two edges at one distance, the first in the graph's order.
	 */
	snap(point: Coordinate, radiusMeters: number): SnapPoint | null {
		const edge = this.#index.nearestEdge(point, radiusMeters);
		const found = edge === null ? undefined : this.#index.edges[edge];
		const from = this.#places.get(found?.fromNodeId ?? NaN);
		const to = this.#places.get(found?.toNodeId ?? NaN);
		if (edge === null || found === undefined || from === undefined || to === undefined) return null;
		const { fraction } = projectOntoSegment(point, from, to);
		const offsetMeters = found.lengthMeters * fraction;
		const weight = this.#index.weight(edge);
		return {
			edge,
			coordinate: interpolate(from, to, fraction),
			endpoints: [
				{ node: found.fromNodeId, cost: Math.max(0, offsetMeters) * weight },
				{ node: found.toNodeId, cost: Math.max(0, found.lengthMeters - offsetMeters) * weight }
			]
		};
	}

	/**
	 * The cheapest path from node `start` to node `end` costing no more than
	 * `maximumDistance`, over no edge of `banned`, or `null` for none
	 * (TrailMatcherGraphIndex+Routing.swift:138-180).
	 */
	shortestPath(
		start: number,
		end: number,
		maximumDistance: number,
		banned: ReadonlySet<number> = NOTHING_BANNED
	): NodePath | null {
		if (!this.#places.has(start) || !this.#places.has(end)) return null;
		if (start === end) return { nodes: [start], edges: [], distance: 0 };
		const key = start < end ? `${String(start)}:${String(end)}` : `${String(end)}:${String(start)}`;
		const mayKeep = banned.size === 0;
		const kept = mayKeep ? this.#paths.get(key) : undefined;
		if (kept !== undefined) {
			if (kept.distance > maximumDistance) return null;
			return kept.nodes[0] === start ? kept : reversed(kept);
		}
		const path = this.#dijkstra(start, end, maximumDistance, banned);
		if (path !== null && mayKeep) this.#paths.set(key, path);
		return path;
	}

	#dijkstra(
		start: number,
		end: number,
		maximumDistance: number,
		banned: ReadonlySet<number>
	): NodePath | null {
		const distances = new Map<number, number>([[start, 0]]);
		const previous = new Map<number, { readonly node: number; readonly edge: number }>();
		const frontier = new MinHeap<Reached>(reachedFirst);
		frontier.push([0, start]);
		for (let current = frontier.pop(); current !== undefined; current = frontier.pop()) {
			const [distance, node] = current;
			if (distance !== distances.get(node) || distance > maximumDistance) continue;
			if (node === end) break;
			for (const neighbor of this.#neighbors.get(node) ?? []) {
				if (banned.has(neighbor.edge)) continue;
				const reached = distance + neighbor.cost;
				if (reached > maximumDistance || reached >= (distances.get(neighbor.node) ?? Infinity)) {
					continue;
				}
				distances.set(neighbor.node, reached);
				previous.set(neighbor.node, { node, edge: neighbor.edge });
				frontier.push([reached, neighbor.node]);
			}
		}
		const distance = distances.get(end);
		return distance === undefined ? null : pathTo(end, start, previous, distance);
	}

	#link(node: number, neighbor: Neighbor): void {
		const list = this.#neighbors.get(node);
		if (list === undefined) this.#neighbors.set(node, [neighbor]);
		else list.push(neighbor);
	}
}

const NOTHING_BANNED: ReadonlySet<number> = new Set();

function pathTo(
	end: number,
	start: number,
	previous: ReadonlyMap<number, { readonly node: number; readonly edge: number }>,
	distance: number
): NodePath | null {
	const nodes = [end];
	const edges: number[] = [];
	let cursor = end;
	while (cursor !== start) {
		const step = previous.get(cursor);
		if (step === undefined) return null;
		edges.push(step.edge);
		cursor = step.node;
		nodes.push(cursor);
	}
	return { nodes: nodes.reverse(), edges: edges.reverse(), distance };
}

function reversed(path: NodePath): NodePath {
	return {
		nodes: [...path.nodes].reverse(),
		edges: [...path.edges].reverse(),
		distance: path.distance
	};
}

type Reached = readonly [cost: number, node: number];

/**
 * The cheaper first, and of two at one cost the lower id: the app's
 * `Heap<HeapEntry>` order (TrailMatcherGraphIndex+Routing.swift:43-53).
 */
function reachedFirst([cost, node]: Reached, [otherCost, otherNode]: Reached): boolean {
	return cost === otherCost ? node < otherNode : cost < otherCost;
}
