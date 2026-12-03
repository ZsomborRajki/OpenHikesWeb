import { describe, expect, it } from 'vitest';
import { regionBounds } from './trail-graph-grid.ts';
import type { SquareWay, TrailGraphSquareFile } from './trail-graph-square-file.ts';
import { wayThrough } from './trail-graph-square.fixtures.ts';
import { EMPTY_TRAIL_GRAPH, isEmptyGraph, mergedGraph, regionGraph } from './trail-graph.ts';

/** The region over the Thumsee, and its box. */
const REGION = { zoom: 12, x: 2194, y: 1428 };
const BOUNDS = regionBounds(REGION);
const MIDDLE = (BOUNDS.south + BOUNDS.north) / 2;
const EAST_EDGE = regionBounds({ zoom: 12, x: 4095, y: 2047 });
const WEST_EDGE = regionBounds({ zoom: 12, x: 0, y: 2047 });
const GREENWICH = regionBounds({ zoom: 12, x: 2048, y: 2047 });

function square(...ways: SquareWay[]): TrailGraphSquareFile {
	return { coordinateScale: 1_000_000, ways };
}

describe('a trail graph', () => {
	it('reads a way that crosses the region between two points outside it, whole', () => {
		const crossing = wayThrough(20, 'track', {}, [
			[3, MIDDLE, BOUNDS.west - 0.01],
			[4, MIDDLE, BOUNDS.east + 0.01]
		]);
		const passing = wayThrough(21, 'track', {}, [
			[5, BOUNDS.north + 0.01, BOUNDS.west],
			[6, BOUNDS.north + 0.02, BOUNDS.east]
		]);

		const graph = regionGraph(square(crossing, passing), BOUNDS);

		expect(graph.edges.map((edge) => edge.wayId)).toEqual([20]);
		expect(graph.nodes.map((node) => node.id)).toEqual([3, 4]);
	});

	it('keeps a trail joined where two of its nodes are one point', () => {
		const approach = wayThrough(30, 'path', {}, [
			[1, 47.729, 12.86],
			[2, 47.73, 12.86]
		]);
		const joint = wayThrough(31, 'path', {}, [
			[2, 47.73, 12.86],
			[3, 47.7300001, 12.86]
		]);
		const onward = wayThrough(32, 'path', {}, [
			[3, 47.7300001, 12.86],
			[4, 47.731, 12.86]
		]);

		const { edges } = regionGraph(square(approach, joint, onward), BOUNDS);

		expect(joint.nodes[0]?.latitude).toBe(joint.nodes[1]?.latitude);
		expect(edges.map((edge) => edge.wayId)).toEqual([30, 31, 32]);
		expect(edges[1]?.lengthMeters).toBe(0);
		expect(edges.slice(1).every((edge, index) => edges[index]?.toNodeId === edge.fromNodeId)).toBe(
			true
		);
	});

	it('numbers each step by its place in the way, counting the steps it leaves out', () => {
		const repeated = wayThrough(40, 'path', { surface: 'gravel', sacScale: 'hiking' }, [
			[1, 47.72, 12.85],
			[1, 47.72, 12.85],
			[2, 47.721, 12.85],
			[3, 47.722, 12.85]
		]);

		const { edges } = regionGraph(square(repeated), BOUNDS);

		expect(edges.map((edge) => [edge.segmentIndex, edge.fromNodeId, edge.toNodeId])).toEqual([
			[1, 1, 2],
			[2, 2, 3]
		]);
		expect(edges[0]).toMatchObject({
			highway: 'path',
			tags: { surface: 'gravel', sacScale: 'hiking' }
		});
		expect(edges[0]?.lengthMeters).toBeCloseTo(111.195, 2);
	});

	it('leaves out a step to a node off the slippy map', () => {
		const north = { zoom: 12, x: 2048, y: 0 };
		const polar = wayThrough(50, 'path', {}, [
			[1, 85.05, 0.01],
			[2, 85.06, 0.01],
			[3, 85.04, 0.02]
		]);

		const { edges } = regionGraph(square(polar), regionBounds(north));

		expect(edges).toEqual([]);
	});

	it('reads a trail across the antimeridian whole into the regions at both edges of the map', () => {
		const trail = wayThrough(600, 'path', {}, [
			[6000, 0.01, 179.9],
			[6001, 0.01, -179.9],
			[6002, 0.01, -179.85]
		]);

		for (const bounds of [EAST_EDGE, WEST_EDGE]) {
			const graph = regionGraph(square(trail), bounds);
			expect(graph.nodes.map((node) => node.id)).toEqual([6000, 6001, 6002]);
			expect(graph.edges.map((edge) => edge.segmentIndex)).toEqual([0, 1]);
			expect(graph.edges[0]?.lengthMeters).toBeGreaterThan(22_000);
			expect(graph.edges[0]?.lengthMeters).toBeLessThan(22_500);
		}
		expect(regionGraph(square(trail), GREENWICH)).toEqual(EMPTY_TRAIL_GRAPH);
	});

	it('merges regions by node and by edge, each once, in order', () => {
		const shared = wayThrough(70, 'path', {}, [
			[7, 47.72, 12.85],
			[8, 47.73, 12.86]
		]);
		const later = wayThrough(60, 'track', {}, [
			[9, 47.72, 12.86],
			[7, 47.72, 12.85]
		]);
		const first = regionGraph(square(shared), BOUNDS);
		const second = regionGraph(square(later, shared), BOUNDS);

		const merged = mergedGraph([first, second]);

		expect(merged.nodes.map((node) => node.id)).toEqual([7, 8, 9]);
		expect(merged.edges.map((edge) => edge.wayId)).toEqual([60, 70]);
		expect(merged.edges[1]).toBe(second.edges[1]);
	});

	it('is empty with no nodes or no edges', () => {
		const lone = wayThrough(80, 'path', {}, [[1, 47.72, 12.85]]);

		expect(isEmptyGraph(EMPTY_TRAIL_GRAPH)).toBe(true);
		expect(isEmptyGraph(regionGraph(square(lone), BOUNDS))).toBe(true);
		expect(isEmptyGraph({ nodes: [{ id: 1, latitude: 0, longitude: 0 }], edges: [] })).toBe(true);
	});
});
