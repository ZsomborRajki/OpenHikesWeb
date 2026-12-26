// TrailMatcherGraphIndex.swift, dense transitions without distance evidence.
// The two partial edges are measured in meters. Only the path through
// intervening nodes pays the walking network's surcharge for roads.
import { interpolate, type Coordinate } from '#lib/general/geodesy.ts';
import { withoutDuplicates } from './trail-leg-router.ts';
import type { NodePath, TrailRoutingIndex } from './trail-routing-index.ts';

interface Candidate {
	readonly edge: number;
	readonly from: number;
	readonly to: number;
	readonly offset: number;
	readonly length: number;
	readonly off: number;
	readonly coordinate: Coordinate;
	readonly weight: number;
}
function nearer(a: Candidate, b: Candidate) {
	return a.off - b.off || a.edge - b.edge;
}

export function candidates(index: TrailRoutingIndex, point: Coordinate, reach: number) {
	const nearest = new Map<number, Candidate>();
	index.walking.forEachProjection(point, reach, (edge, { fraction, offRouteMeters }) => {
		const way = index.walking.edges[edge];
		if (!way) return;
		const { fromNodeId: from, toNodeId: to, lengthMeters: length, wayId } = way;
		const [a, b] = index.placesAlong({ nodes: [from, to], edges: [edge], distance: length });
		if (!a || !b) return;
		const candidate = {
			edge,
			from,
			to,
			length,
			offset: length * fraction,
			off: offRouteMeters,
			coordinate: interpolate(a, b, fraction),
			weight: index.walking.weight(edge)
		};
		const held = nearest.get(wayId);
		if (!held || nearer(candidate, held) < 0) nearest.set(wayId, candidate);
	});
	// TrailStrokeMatcher.maximumCandidates
	return [...nearest.values()].sort(nearer).slice(0, 6);
}

function endpoints(c: Candidate) {
	return [
		{ node: c.from, opposite: c.to, cost: c.offset, direction: -(c.edge + 1) },
		{ node: c.to, opposite: c.from, cost: c.length - c.offset, direction: c.edge + 1 }
	];
}
type Endpoint = ReturnType<typeof endpoints>[number];
interface Walk {
	distance: number;
	coordinates: Coordinate[];
	signature: string;
}

// Shortest paths cannot reverse internally. Check where each partial
// edge meets the path, including parallel edges over the same two nodes.
function doublesBack(a: Endpoint, path: NodePath, b: Endpoint) {
	const leaves = a.cost > 1e-6;
	const arrives = b.cost > 1e-6;
	if (!path.edges.length) return leaves && arrives && a.opposite === b.opposite;
	return (leaves && a.opposite === path.nodes[1]) || (arrives && b.opposite === path.nodes.at(-2));
}

function signature(index: TrailRoutingIndex, a: Endpoint, path: NodePath, b: Endpoint) {
	const steps = path.edges.map((edge, i) =>
		index.walking.edges[edge]?.fromNodeId === path.nodes[i] ? edge + 1 : -(edge + 1)
	);
	// TrailMatcher.minimumSigmaMeters, for identifying equivalent walks.
	if (a.cost > 4) steps.unshift(a.direction);
	if (b.cost > 4) steps.push(-b.direction);
	return steps.join(',');
}

export function transition(
	index: TrailRoutingIndex,
	start: Candidate,
	end: Candidate,
	drawn: number,
	reach: number
) {
	// TrailStrokeMatcher.parameters allows a path to switch back.
	const budget = drawn * 4 + reach * 3;
	const options = new Map<string, Walk>();
	function add(walk: Walk) {
		if (
			walk.distance <= budget &&
			walk.distance < (options.get(walk.signature)?.distance ?? Infinity)
		)
			options.set(walk.signature, walk);
	}
	if (start.edge === end.edge)
		add({
			distance: Math.abs(end.offset - start.offset),
			coordinates: [start.coordinate, end.coordinate],
			signature: String((start.edge + 1) * (end.offset >= start.offset ? 1 : -1))
		});
	for (const a of endpoints(start)) {
		for (const b of endpoints(end)) {
			const available = budget - a.cost - b.cost;
			if (available < 0) continue;
			const path = index.shortestPath(a.node, b.node, available);
			if (!path || doublesBack(a, path, b)) continue;
			add({
				distance: a.cost + path.distance + b.cost,
				coordinates: withoutDuplicates([
					start.coordinate,
					...index.placesAlong(path),
					end.coordinate
				]),
				signature: signature(index, a, path, b)
			});
		}
	}
	return [...options.values()].sort(
		(a, b) => Math.abs(a.distance - drawn) - Math.abs(b.distance - drawn) || a.distance - b.distance
	)[0];
}
