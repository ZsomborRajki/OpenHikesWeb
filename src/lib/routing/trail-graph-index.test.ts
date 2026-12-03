import { describe, expect, it } from 'vitest';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { regionBounds } from './trail-graph-grid.ts';
import { TrailGraphIndex, projectOntoSegment } from './trail-graph-index.ts';
import { readTrailGraphSquare } from './trail-graph-square-file.ts';
import { goldenSquares, wayThrough } from './trail-graph-square.fixtures.ts';
import { regionGraph, type TrailGraph } from './trail-graph.ts';

/** Meters in a degree of latitude, and of longitude at 47.63°, on the app's sphere. */
const METERS_PER_DEGREE_LATITUDE = 111_195.08;
const METERS_PER_DEGREE_LONGITUDE = 74_933;
const BASE = { latitude: 47.63, longitude: 12.86 };

function eastOf(point: Coordinate, meters: number): Coordinate {
	return {
		latitude: point.latitude,
		longitude: point.longitude + meters / METERS_PER_DEGREE_LONGITUDE
	};
}

function northOf(point: Coordinate, meters: number): Coordinate {
	return {
		latitude: point.latitude + meters / METERS_PER_DEGREE_LATITUDE,
		longitude: point.longitude
	};
}

/** Ways of one step each, from `[way, highway, from, to]`, every node its own. */
function graphOf(ways: readonly (readonly [number, string, Coordinate, Coordinate])[]): TrailGraph {
	const square = {
		coordinateScale: 1_000_000,
		ways: ways.map(([id, highway, from, to]) =>
			wayThrough(id, highway, {}, [
				[id * 10, from.latitude, from.longitude],
				[id * 10 + 1, to.latitude, to.longitude]
			])
		)
	};
	return regionGraph(square, { south: -90, west: -180, north: 90, east: 180 });
}

/** A path running north from `BASE` for 300 m, and a road beside it `apart` meters east. */
function pathAndRoad(apart: number, road = 'service'): TrailGraph {
	return graphOf([
		[1, 'path', BASE, northOf(BASE, 300)],
		[2, road, eastOf(BASE, apart), northOf(eastOf(BASE, apart), 300)]
	]);
}

async function goldenGraph(): Promise<TrailGraph> {
	const file = goldenSquares()['routing/12/2194/1428'];
	if (file === undefined) throw new Error('The golden square over the Thumsee is missing.');
	const read = await readTrailGraphSquare(file, inflateRaw);
	if (!read.ok) throw new Error(`The golden square is ${read.problem}.`);
	return regionGraph(read.square, regionBounds({ zoom: 12, x: 2194, y: 1428 }));
}

describe('a trail graph index', () => {
	it('projects a point square onto a segment beside it', () => {
		const projection = projectOntoSegment(eastOf(northOf(BASE, 100), 10), BASE, northOf(BASE, 300));

		expect(projection.fraction).toBeCloseTo(1 / 3, 3);
		expect(projection.offRouteMeters).toBeCloseTo(10, 1);
	});

	it('projects a point past a segment’s end onto that end', () => {
		const projection = projectOntoSegment(northOf(BASE, 340), BASE, northOf(BASE, 300));

		expect(projection.fraction).toBe(1);
		expect(projection.offRouteMeters).toBeCloseTo(40, 1);
	});

	it('projects onto a segment of no length as onto its one point', () => {
		const projection = projectOntoSegment(eastOf(BASE, 30), BASE, BASE);

		expect(projection.fraction).toBe(0);
		expect(projection.offRouteMeters).toBeCloseTo(30, 1);
	});

	it('takes a segment across the antimeridian the short way', () => {
		const projection = projectOntoSegment(
			{ latitude: 0, longitude: 180 },
			{ latitude: 0.0001, longitude: 179.9999 },
			{ latitude: 0.0001, longitude: -179.9999 }
		);

		expect(projection.fraction).toBeCloseTo(0.5, 6);
		expect(projection.offRouteMeters).toBeCloseTo(11.12, 1);
	});

	it('finds the edge nearest a point, and none beyond the radius', () => {
		const index = new TrailGraphIndex(pathAndRoad(100));

		expect(index.nearestEdge(eastOf(northOf(BASE, 150), 20), 25)).toBe(0);
		expect(index.nearestEdge(eastOf(northOf(BASE, 150), 30), 25)).toBeNull();
	});

	it('holds the trails alone, and not the road beside them', () => {
		const index = new TrailGraphIndex(pathAndRoad(12));

		expect(index.edges.map((edge) => edge.highway)).toEqual(['path']);
		expect(index.nearestEdge(eastOf(northOf(BASE, 150), 11), 25)).toBe(0);
	});

	it('holds every way of a walking network, a road costing more than a trail', () => {
		const index = new TrailGraphIndex(pathAndRoad(12, 'residential'), 'walking');

		expect(index.nearestEdge(eastOf(northOf(BASE, 150), 11), 25)).toBe(1);
		expect([index.weight(0), index.weight(1)]).toEqual([1, 1.5]);
		expect(new TrailGraphIndex(pathAndRoad(12, 'residential')).weight(0)).toBe(1);
	});

	it('stays on the way it prefers unless another is more than its meters nearer', () => {
		const index = new TrailGraphIndex(pathAndRoad(12, 'track'));
		const drifted = eastOf(northOf(BASE, 150), 7);
		const across = eastOf(northOf(BASE, 150), 9);

		expect(index.nearestEdge(drifted, 25)).toBe(1);
		expect(index.nearestEdge(drifted, 25, { wayId: 1, meters: 5 })).toBe(0);
		expect(index.nearestEdge(across, 25, { wayId: 1, meters: 5 })).toBe(1);
	});

	it('tells two edges at one distance apart by their order in the graph', () => {
		const index = new TrailGraphIndex(
			graphOf([
				[5, 'path', eastOf(BASE, -10), northOf(eastOf(BASE, -10), 100)],
				[4, 'path', eastOf(BASE, 10), northOf(eastOf(BASE, 10), 100)]
			])
		);

		expect(index.edges.map((edge) => edge.wayId)).toEqual([4, 5]);
		expect(index.nearestEdge(northOf(BASE, 50), 25)).toBe(0);
	});

	it('reads a long edge from anywhere along it', () => {
		const index = new TrailGraphIndex(graphOf([[1, 'track', BASE, northOf(BASE, 20_000)]]));

		expect(index.nearestEdge(eastOf(northOf(BASE, 15_000), 10), 25)).toBe(0);
	});

	it('searches every edge for a point at the pole, where east has no width', () => {
		const index = new TrailGraphIndex(pathAndRoad(12, 'track'));

		expect(index.nearestEdge({ latitude: 90, longitude: 0 }, 25)).toBeNull();
		expect(index.nearestEdge(eastOf(northOf(BASE, 150), 1), 25)).toBe(0);
	});

	it('calls each edge near a point once, with where the point lands on it', () => {
		const index = new TrailGraphIndex(pathAndRoad(12, 'track'));
		const landed: [number, number][] = [];

		index.forEachProjection(eastOf(northOf(BASE, 150), 6), 25, (edge, { offRouteMeters }) =>
			landed.push([edge, Math.round(offRouteMeters)])
		);

		expect(landed.sort()).toEqual([
			[0, 6],
			[1, 6]
		]);
	});

	// Measuring every edge for each of 2,000 places is slow on purpose, so this
	// test gets more than the default five seconds: under coverage, on a shared
	// runner, it takes about four.
	it('finds what a search of every edge finds, over a valley’s worth of trails', async () => {
		const graph = await goldenGraph();
		const index = new TrailGraphIndex(graph, 'walking');
		const bounds = regionBounds({ zoom: 12, x: 2194, y: 1428 });
		const places = new Map(graph.nodes.map((node) => [node.id, node]));
		let found = 0;

		for (let sample = 0; sample < 2000; sample += 1) {
			const point = {
				latitude: bounds.south + (bounds.north - bounds.south) * ((sample * 0.6180339887) % 1),
				longitude: bounds.west + (bounds.east - bounds.west) * ((sample * 0.7548776662) % 1)
			};
			const nearest = index.nearestEdge(point, 60);
			expect(nearest).toBe(bruteForceNearest(index, places, point, 60));
			if (nearest !== null) found += 1;
		}
		expect(found).toBeGreaterThan(100);
	}, 20_000);
});

/** The edge `index.nearestEdge` should find, by measuring every one; `places` are the graph's nodes by id. */
function bruteForceNearest(
	index: TrailGraphIndex,
	places: ReadonlyMap<number, Coordinate>,
	point: Coordinate,
	radius: number
): number | null {
	let nearest: number | null = null;
	let nearestMeters = Infinity;
	for (const [position, edge] of index.edges.entries()) {
		const from = places.get(edge.fromNodeId);
		const to = places.get(edge.toNodeId);
		if (from === undefined || to === undefined) continue;
		const { offRouteMeters } = projectOntoSegment(point, from, to);
		if (offRouteMeters <= radius && offRouteMeters < nearestMeters) {
			nearest = position;
			nearestMeters = offRouteMeters;
		}
	}
	return nearest;
}
