//
// The ways a drawn leg can take through the trail graph, as the iOS app finds
// them (TrailLegRouter.swift:459-562): the cheapest between the two points
// its ends landed on, and up to two others.
//
// Not the second and third cheapest, which on a network of paths are the
// cheapest with one corner cut differently: no choice anyone would click.
// Each round bans the middle half of every way found so far and asks again,
// so what comes back leaves them all somewhere in the middle and joins them
// again: a different valley, the other side of a lake. It is offered only if
// it costs at most half as much again as the cheapest, end to end, and
// shares no more than 70% of its cost with any way already on offer.
//

import type { NodePath, SnapPoint, TrailRoutingIndex } from './trail-routing-index.ts';

/** The ways offered beside the one drawn, and how they are held apart (TrailLegRouter.swift:146-153). */
const MAXIMUM_ALTERNATIVES = 2;
const MAXIMUM_ALTERNATIVE_STRETCH = 1.5;
const MAXIMUM_SHARED_FRACTION = 0.7;

export interface FoundPath {
	readonly path: NodePath;
	/** What it costs end to end: the stretch of edge at either end included. */
	readonly total: number;
}

/**
 * The cheapest way from one snapped point to the other within `ceiling`,
 * over no edge of `banned`: either end of either edge can be the one left
 * through, so four ways are asked, and the first of two equal ones kept
 * (TrailLegRouter.swift:459-494).
 */
export function cheapestPath(
	index: TrailRoutingIndex,
	start: SnapPoint,
	end: SnapPoint,
	ceiling: number,
	banned?: ReadonlySet<number>
): FoundPath | null {
	let best: FoundPath | null = null;
	for (const from of start.endpoints) {
		for (const to of end.endpoints) {
			const available = ceiling - from.cost - to.cost;
			if (available < 0) continue;
			const path = index.shortestPath(from.node, to.node, available, banned);
			if (path === null) continue;
			const total = from.cost + path.distance + to.cost;
			if (best !== null && best.total <= total) continue;
			best = { path, total };
		}
	}
	return best;
}

/** Up to two other ways, each different from every way already on offer (TrailLegRouter.swift:512-562). */
export function alternativesTo(
	best: FoundPath,
	start: SnapPoint,
	end: SnapPoint,
	index: TrailRoutingIndex
): NodePath[] {
	const ceiling = best.total * MAXIMUM_ALTERNATIVE_STRETCH;
	const offered = [best.path];
	while (offered.length <= MAXIMUM_ALTERNATIVES) {
		const banned = new Set(offered.flatMap((path) => middleEdges(path, index)));
		if (banned.size === 0) break;
		const candidate = cheapestPath(index, start, end, ceiling, banned);
		if (candidate === null || !isDistinct(candidate.path, offered, index)) break;
		offered.push(candidate.path);
	}
	return offered.slice(1);
}

/** The edges that reach into the middle half of `path`'s cost, both bounds included. */
export function middleEdges(path: NodePath, index: TrailRoutingIndex): number[] {
	const [from, to] = [path.distance / 4, (path.distance * 3) / 4];
	let traveled = 0;
	const banned: number[] = [];
	for (const edge of path.edges) {
		const cost = index.cost(edge);
		if (traveled <= to && traveled + cost >= from) banned.push(edge);
		traveled += cost;
	}
	return banned;
}

/** Whether `candidate` shares no more than 70% of its cost with any way on offer. */
export function isDistinct(
	candidate: NodePath,
	offered: readonly NodePath[],
	index: TrailRoutingIndex
): boolean {
	if (!(candidate.distance > 0)) return false;
	const own = new Set(candidate.edges);
	return offered.every((path) => {
		let shared = 0;
		for (const edge of new Set(path.edges)) if (own.has(edge)) shared += index.cost(edge);
		return shared <= candidate.distance * MAXIMUM_SHARED_FRACTION;
	});
}
