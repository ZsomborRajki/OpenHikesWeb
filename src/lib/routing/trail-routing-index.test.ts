import { describe, expect, it } from 'vitest';
import { regionGraph } from './trail-graph.ts';
import { wayThrough } from './trail-graph-square.fixtures.ts';
import type { SquareWay } from './trail-graph-square-file.ts';
import { TrailRoutingIndex } from './trail-routing-index.ts';

const THE_WORLD = { south: -90, west: -180, north: 90, east: 180 };

function indexOf(ways: readonly SquareWay[]): TrailRoutingIndex {
	return new TrailRoutingIndex(regionGraph({ coordinateScale: 1_000_000, ways }, THE_WORLD));
}

/**
 * A square of paths, 1 at the south-west, 2 at the north-west, 3 at the
 * north-east, 4 at the south-east, each side the same length: two ways of
 * one cost from 1 to 3.
 */
const SQUARE = [
	wayThrough(1, 'path', {}, [
		[1, 47.7, 12.8],
		[2, 47.701, 12.8]
	]),
	wayThrough(2, 'path', {}, [
		[2, 47.701, 12.8],
		[3, 47.701, 12.8015]
	]),
	wayThrough(3, 'path', {}, [
		[1, 47.7, 12.8],
		[4, 47.7, 12.8015]
	]),
	wayThrough(4, 'path', {}, [
		[4, 47.7, 12.8015],
		[3, 47.701, 12.8015]
	])
];

describe('the routing index', () => {
	it('finds the cheapest way, and of two at one cost the one through the lower node', () => {
		const index = indexOf(SQUARE);

		const path = index.shortestPath(1, 3, Infinity);

		expect(path?.nodes).toEqual([1, 2, 3]);
		expect(path?.distance).toBeCloseTo(index.cost(0) + index.cost(1), 9);
	});

	it('goes through the lower node of two at one cost, wherever its edges come in the graph', () => {
		const index = indexOf([
			wayThrough(1, 'path', {}, [
				[1, 47.7, 12.8],
				[9, 47.701, 12.8],
				[3, 47.702, 12.8]
			]),
			wayThrough(2, 'path', {}, [
				[1, 47.7, 12.8],
				[5, 47.701, 12.8],
				[3, 47.702, 12.8]
			])
		]);

		expect(index.shortestPath(1, 3, Infinity)?.nodes).toEqual([1, 5, 3]);
		expect(index.shortestPath(3, 1, Infinity)?.nodes).toEqual([3, 5, 1]);
	});

	it('goes round an edge it is told to avoid', () => {
		const index = indexOf(SQUARE);

		expect(index.shortestPath(1, 3, Infinity, new Set([0]))?.nodes).toEqual([1, 4, 3]);
	});

	it('finds no way that costs more than it may', () => {
		const index = indexOf(SQUARE);
		const cost = index.cost(0) + index.cost(1);

		expect(index.shortestPath(1, 3, cost - 0.01)).toBeNull();
		expect(index.shortestPath(1, 3, cost + 0.01)).not.toBeNull();
	});

	it('keeps a way asked with nothing avoided, and gives it back either way round', () => {
		const index = indexOf(SQUARE);

		const there = index.shortestPath(1, 3, Infinity);
		const back = index.shortestPath(3, 1, Infinity);

		expect(index.shortestPath(1, 3, Infinity)).toBe(there);
		expect(back?.nodes).toEqual([3, 2, 1]);
		expect(back?.edges).toEqual([...(there?.edges ?? [])].reverse());
		expect(index.shortestPath(3, 1, (there?.distance ?? 0) - 1)).toBeNull();
	});

	it('is a way of no edges from a node to itself, and none to a node it does not hold', () => {
		const index = indexOf(SQUARE);

		expect(index.shortestPath(2, 2, 0)).toEqual({ nodes: [2], edges: [], distance: 0 });
		expect(index.shortestPath(1, 99, Infinity)).toBeNull();
	});

	it('finds no way between two pieces of path that do not meet', () => {
		const index = indexOf([
			wayThrough(1, 'path', {}, [
				[1, 47.7, 12.8],
				[2, 47.701, 12.8]
			]),
			wayThrough(2, 'path', {}, [
				[3, 47.7, 12.81],
				[4, 47.701, 12.81]
			])
		]);

		expect(index.shortestPath(1, 4, Infinity)).toBeNull();
	});

	it('costs a road more than a path of the same length', () => {
		const index = indexOf([
			wayThrough(1, 'path', {}, [
				[1, 47.7, 12.8],
				[2, 47.701, 12.8]
			]),
			wayThrough(2, 'secondary', {}, [
				[3, 47.7, 12.81],
				[4, 47.701, 12.81]
			])
		]);

		expect(index.cost(1)).toBeCloseTo(index.cost(0) * 3, 6);
	});

	it('lands a point on the nearest edge, and says what leaving it either way costs', () => {
		const index = indexOf([
			wayThrough(1, 'tertiary', {}, [
				[1, 47.7, 12.8],
				[2, 47.701, 12.8]
			])
		]);

		const snapped = index.snap({ latitude: 47.70025, longitude: 12.8001 }, 100);
		const [from, to] = snapped?.endpoints ?? [];

		expect(snapped?.coordinate.longitude).toBe(12.8);
		expect(snapped?.coordinate.latitude).toBeCloseTo(47.70025, 9);
		expect(from?.node).toBe(1);
		// A quarter of the way along a tertiary road, which costs twice a path.
		expect(from?.cost).toBeCloseTo(index.cost(0) / 4, 6);
		expect(to?.node).toBe(2);
		expect(to?.cost).toBeCloseTo((index.cost(0) * 3) / 4, 6);
		expect(index.cost(0)).toBeCloseTo(111.195 * 2, 2);
		expect(index.snap({ latitude: 47.7005, longitude: 12.81 }, 100)).toBeNull();
	});

	it('lands a point on a node shared by two edges on the first of them', () => {
		const index = indexOf(SQUARE);

		expect(index.snap({ latitude: 47.701, longitude: 12.8 }, 100)?.edge).toBe(0);
	});
});
