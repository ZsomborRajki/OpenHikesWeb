import { describe, expect, it } from 'vitest';
import { regionGraph } from './trail-graph.ts';
import { wayThrough } from './trail-graph-square.fixtures.ts';
import { isDistinct, middleEdges } from './trail-leg-paths.ts';
import { TrailRoutingIndex, type NodePath } from './trail-routing-index.ts';

/** Ten steps north along one meridian, an edge each. */
const INDEX = new TrailRoutingIndex(
	regionGraph(
		{
			coordinateScale: 1_000_000,
			ways: [
				wayThrough(
					1,
					'path',
					{},
					Array.from({ length: 11 }, (_, index) => [index + 1, 47.7 + index * 0.001, 12.8] as const)
				)
			]
		},
		{ south: -90, west: -180, north: 90, east: 180 }
	)
);

function pathOver(edges: readonly number[]): NodePath {
	return {
		nodes: [],
		edges,
		distance: edges.reduce((total, edge) => total + INDEX.cost(edge), 0)
	};
}

describe('the ways a leg can take', () => {
	it('bans every edge that reaches into the middle half of a way, both bounds included', () => {
		// Four steps of one cost: the first ends where the middle half starts, the last starts where it ends.
		const cost = INDEX.cost(0);
		const fourSteps = { nodes: [], edges: [0, 0, 0, 0], distance: 4 * cost };

		expect(middleEdges(fourSteps, INDEX)).toEqual([0, 0, 0, 0]);
		expect(middleEdges(pathOver([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), INDEX)).toEqual([
			2, 3, 4, 5, 6, 7
		]);
		expect(middleEdges(pathOver([]), INDEX)).toEqual([]);
	});

	it('offers a way sharing no more than 70% of its cost with any way on offer', () => {
		const candidate = pathOver([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

		expect(isDistinct(candidate, [pathOver([0, 1, 2, 3, 4, 5])], INDEX)).toBe(true);
		expect(isDistinct(candidate, [pathOver([0, 1, 2, 3, 4, 5, 6, 7])], INDEX)).toBe(false);
		expect(
			isDistinct(candidate, [pathOver([9]), pathOver([0, 1, 2, 3, 4, 5, 6, 7, 8])], INDEX)
		).toBe(false);
	});

	it('counts an edge a way on offer crosses twice once', () => {
		const candidate = pathOver([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

		expect(isDistinct(candidate, [pathOver([0, 1, 2, 3, 3, 3, 4, 5])], INDEX)).toBe(true);
	});

	it('offers no way that costs nothing', () => {
		expect(isDistinct(pathOver([]), [pathOver([0])], INDEX)).toBe(false);
	});
});
