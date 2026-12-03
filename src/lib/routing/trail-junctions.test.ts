import { describe, expect, it } from 'vitest';
import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { junctionPasses } from './trail-junctions.ts';
import type { TrailGraph, TrailGraphEdge } from './trail-graph.ts';

const ORIGIN = { latitude: 47.6, longitude: 12.98 };
const METERS_PER_DEGREE = 111_320;

/** A place so many meters east and north of the origin. */
function spot(east: number, north: number): Coordinate {
	return {
		latitude: ORIGIN.latitude + north / METERS_PER_DEGREE,
		longitude:
			ORIGIN.longitude + east / (METERS_PER_DEGREE * Math.cos((ORIGIN.latitude * Math.PI) / 180))
	};
}

/** A graph of the nodes given, joined by `edges` of `highway`. */
function graphOf(
	nodes: Record<number, Coordinate>,
	edges: readonly (readonly [number, number, string?])[]
): TrailGraph {
	return {
		nodes: Object.entries(nodes).map(([id, at]) => ({ id: Number(id), ...at })),
		edges: edges.map(([from, to, highway = 'path'], index): TrailGraphEdge => ({
			wayId: index,
			segmentIndex: 0,
			fromNodeId: from,
			toNodeId: to,
			lengthMeters: distanceMeters(nodes[from] ?? ORIGIN, nodes[to] ?? ORIGIN),
			highway,
			tags: {}
		}))
	};
}

/** A fork 500 m north of the origin, node 1, with three paths leaving it, a bend 250 m north, and a crossing of roads 900 m north. */
const NODES = {
	1: spot(0, 500),
	2: spot(0, 0),
	3: spot(0, 1000),
	4: spot(300, 600),
	5: spot(0, 900),
	6: spot(-200, 900),
	7: spot(200, 900),
	8: spot(0, 1200),
	9: spot(0, 250)
};
const GRAPH = graphOf(NODES, [
	[2, 9],
	[9, 1],
	[1, 3],
	[1, 4],
	[5, 6, 'residential'],
	[5, 7, 'residential'],
	[5, 8, 'residential'],
	[3, 3]
]);

/** A line through `corners`, with each point's distance along it, a pause before point `paused`. */
function lineThrough(corners: readonly Coordinate[], paused = -1) {
	const distances: number[] = [];
	let total = 0;
	corners.forEach((at, index) => {
		const before = corners[index - 1];
		if (before !== undefined && index !== paused) total += distanceMeters(before, at);
		distances.push(total);
	});
	return { coordinates: corners, distances };
}

describe('the junctions along a line', () => {
	it('are where it passes a node three trails leave, and not a bend or a crossing of roads', () => {
		const { coordinates, distances } = lineThrough([spot(5, 0), spot(5, 1200)]);

		const passes = junctionPasses(coordinates, distances, GRAPH);

		expect(passes).toHaveLength(1);
		expect(passes[0]).toBeCloseTo(500, -1);
	});

	it('are none where the line passes further than 15 m off, or along a paused leg', () => {
		const wide = lineThrough([spot(20, 0), spot(20, 1200)]);
		const paused = lineThrough([spot(0, 0), spot(0, 400), spot(0, 600), spot(0, 1200)], 2);

		expect(junctionPasses(wide.coordinates, wide.distances, GRAPH)).toEqual([]);
		expect(junctionPasses(paused.coordinates, paused.distances, GRAPH)).toEqual([]);
		expect(junctionPasses(wide.coordinates, wide.distances, graphOf({}, []))).toEqual([]);
	});

	it('count one pass for a node the line goes by on legs close together, at the nearest', () => {
		const zigzag = lineThrough([
			spot(0, 0),
			spot(-10, 495),
			spot(4, 505),
			spot(-3, 512),
			spot(0, 1000)
		]);

		const passes = junctionPasses(zigzag.coordinates, zigzag.distances, GRAPH);

		expect(passes).toHaveLength(1);
		expect(passes[0]).toBeGreaterThan(zigzag.distances[1] ?? 0);
		expect(passes[0]).toBeLessThan(zigzag.distances[2] ?? 0);
	});

	it('count a node again on the way back, in order along the line', () => {
		const there = lineThrough([spot(0, 0), spot(0, 800), spot(3, 0)]);

		const passes = junctionPasses(there.coordinates, there.distances, GRAPH);

		expect(passes).toHaveLength(2);
		expect(passes[0]).toBeCloseTo(500, -1);
		expect(passes[1]).toBeCloseTo(1100, -1);
	});

	it('are found across the antimeridian, and not along a leg too long to search', () => {
		const east = { latitude: 0, longitude: 179.9999 };
		const west = { latitude: 0, longitude: -179.9999 };
		// The fork stands on the antimeridian, which the app files under -180°, whichever side names it.
		const graph = graphOf(
			{
				1: { latitude: 0, longitude: -180 },
				2: east,
				3: west,
				4: { latitude: 0.001, longitude: 180 }
			},
			[
				[1, 2],
				[1, 3],
				[1, 4]
			]
		);
		const across = lineThrough([east, west]);
		const long = lineThrough([spot(0, 0), spot(0, 300_000)]);

		expect(junctionPasses(across.coordinates, across.distances, graph)).toHaveLength(1);
		expect(junctionPasses(long.coordinates, long.distances, GRAPH)).toEqual([]);
	});
});
