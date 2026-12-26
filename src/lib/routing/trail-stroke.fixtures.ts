// The ridge, junction and parallel road in TrailStrokeGround.swift.
import { EARTH_RADIUS_METERS, distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import { TrailRoutingIndex } from './trail-routing-index.ts';
import { StrokeLine } from './trail-stroke.ts';
import type { TrailGraphEdge } from './trail-graph.ts';

const north = (EARTH_RADIUS_METERS * Math.PI) / 180;
const east = north * Math.cos((47.722 * Math.PI) / 180);
export function ridge(latitude: number, meters = 0) {
	return { latitude, longitude: 12.8317 + meters / east };
}
export function side(longitude: number, meters = 0) {
	return { longitude, latitude: 47.722 + meters / north };
}
export function stroke(points: Coordinate[], reach = 40) {
	return { coordinates: new StrokeLine(points).samples(8, 4000), reach };
}
export function ground(road?: number) {
	const heights = Array.from({ length: 9 }, (_, i) => (47718 + i) / 1000);
	const top = heights.map((lat, i) => ({ ...ridge(lat), id: i + 1 }));
	const branch = Array.from({ length: 4 }, (_, i) => ({
		...side(12.8317 + (i + 1) * 0.0015),
		id: 21 + i
	}));
	const lane = road
		? heights.slice(1, -1).map((lat, i) => ({ ...ridge(lat, road), id: 41 + i }))
		: [];
	const nodes = [...top, ...branch, ...lane];
	const edges: TrailGraphEdge[] = [];
	function path(wayId: number, ids: number[], name: string, highway = 'path') {
		let segmentIndex = 0;
		for (const [a, b] of adjacentPairs(ids)) {
			const from = nodes.find((p) => p.id === a),
				to = nodes.find((p) => p.id === b);
			if (from && to)
				edges.push({
					wayId,
					segmentIndex: segmentIndex++,
					fromNodeId: a,
					toNodeId: b,
					highway,
					tags: { name },
					lengthMeters: distanceMeters(from, to)
				});
		}
	}
	path(
		10,
		top.map((p) => p.id),
		'Ridge Path'
	);
	path(20, [5, ...branch.map((p) => p.id)], 'Side Path');
	if (road) path(30, [1, ...lane.map((p) => p.id), 9], 'Valley Road', 'tertiary');
	return new TrailRoutingIndex({ nodes, edges });
}
