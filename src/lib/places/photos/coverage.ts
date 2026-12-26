import {
	distanceMeters,
	interpolate,
	longitudeNear,
	type Coordinate
} from '#lib/general/geodesy.ts';
import { photoCenter, photoSquare } from '#lib/general/photo-square.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import { legMeters } from '#lib/hikes/route-statistics.ts';
import type { RoutePoint } from '#lib/hikes/route.ts';

// A 500 m mesh leaves room for 350 m from a mesh point to its corner
// inside the Worker's 4.5 km circles. Measure from the actual public
// square centers, not the private points we snap to them.
const reach = 4100;
const limit = 16;
export function coverArea(center: Coordinate, w: number, h: number, east: number, north: number) {
	const points: Coordinate[] = [];
	for (let i = -20; i <= 20; i++)
		for (let j = -20; j <= 20; j++) {
			const x = (w * i) / 20,
				y = (h * j) / 20;
			if (Math.hypot(x, y) <= 10000)
				points.push({
					latitude: center.latitude + y / north,
					longitude: longitudeNear(center.longitude + x / east, 0)
				});
		}
	const squares = [...new Set(points.map(photoSquare))];
	const candidates = squares
		.map((square) => {
			const at = photoCenter(square) ?? center;
			return {
				square,
				meters: distanceMeters(center, at),
				hits: points.filter((p) => distanceMeters(p, at) <= reach)
			};
		})
		.sort((a, b) => a.meters - b.meters);
	const selected: number[] = [];
	const taken = new Set<Coordinate>();
	for (let i = 0; i < limit && taken.size < points.length; i++) {
		const best = candidates.reduce((a, b) => (a.hits.length >= b.hits.length ? a : b));
		selected.push(best.square);
		for (const p of best.hits) taken.add(p);
		for (const c of candidates) c.hits = c.hits.filter((p) => !taken.has(p));
	}
	return selected;
}

// Test the corridor every 500 m against the snapped centers. On a
// route longer than sixteen circles can cover, sample equal parts of
// the resulting sequence. Bound the work on implausibly long lines.
export function along(route: readonly RoutePoint[], length: number) {
	const count = Math.min(4096, Math.max(1, Math.ceil(length / 500)));
	const step = length / count;
	const squares = new Map<number, Coordinate>();
	const points: Coordinate[] = [];
	let meters = 0,
		index = 0;
	for (const [from, to] of adjacentPairs(route)) {
		const distance = legMeters(from, to);
		while (distance > 0 && index < count && (index + 0.5) * step <= meters + distance) {
			const point = interpolate(from, to, ((index + 0.5) * step - meters) / distance);
			const square = photoSquare(point);
			if (!squares.has(square)) squares.set(square, photoCenter(square) ?? point);
			points.push(point);
			index++;
		}
		meters += distance;
	}
	const keys = [...squares.keys()];
	if (keys.length <= limit) {
		// Skip redundant cells only when other chosen circles cover all samples.
		const chosen: number[] = [];
		for (const point of points) {
			if (!chosen.some((key) => distanceMeters(point, squares.get(key) ?? point) <= reach))
				chosen.push(photoSquare(point));
		}
		return chosen;
	}
	return Array.from(
		{ length: limit },
		(_, i) => keys[Math.round(((i + 0.5) * (keys.length - 1)) / limit)] ?? 0
	);
}
