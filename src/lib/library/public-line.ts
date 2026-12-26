// HikeLinkLine.swift fills each stream by distance, excluding jumps over
// pauses. Do this before thinning so even a discarded fix informs the line.
import { distanceMeters } from '#lib/general/geodesy.ts';
import { routePieceRanges, type RoutePoint } from '#lib/hikes/route.ts';
import { COORDINATE_FACTOR } from '#lib/hikes/polyline.ts';

function fill(values: (number | undefined)[], distances: number[]) {
	let from = values.findIndex((v) => v !== undefined);
	if (from < 0) return [];
	values.fill(values[from], 0, from);
	for (let to = from + 1; to < values.length; to++) {
		const next = values[to];
		if (next === undefined) continue;
		const previous = values[from] ?? 0;
		const start = distances[from] ?? 0;
		const span = (distances[to] ?? 0) - start;
		for (let i = from + 1; i < to; i++) {
			const fraction = span > 0 ? ((distances[i] ?? 0) - start) / span : 0;
			values[i] = previous + (next - previous) * fraction;
		}
		from = to;
	}
	return values.fill(values[from], from + 1);
}

function clock(route: readonly RoutePoint[], distances: number[]) {
	const start = route.find((p) => p.seconds !== undefined)?.seconds;
	const end = route.findLast((p) => p.seconds !== undefined)?.seconds;
	if (start === undefined || end === undefined || end <= start) return [];
	const offsets = route.map((p) => (p.seconds === undefined ? undefined : p.seconds - start));
	let previous = 0;
	return fill(offsets, distances).map((value) => {
		previous = Math.max(previous, Math.round(value ?? 0));
		return previous;
	});
}

export function publicLine(route: readonly RoutePoint[], times: boolean) {
	let distance = 0;
	const distances = route.map((p, i) => {
		const previous = route[i - 1];
		if (previous && !p.startsSegment) distance += distanceMeters(previous, p);
		return distance;
	});
	const heights = fill(
		route.map(({ elevation: h }) => (h !== undefined && h >= -1000 && h <= 10000 ? h : undefined)),
		distances
	);
	const seconds = times ? clock(route, distances) : [];
	return route.map(({ latitude, longitude, startsSegment }, i): RoutePoint => {
		const elevation = heights[i];
		const time = seconds[i];
		return {
			latitude,
			longitude,
			...(startsSegment ? { startsSegment } : {}),
			...(elevation !== undefined ? { elevation } : {}),
			...(time !== undefined ? { seconds: time } : {})
		};
	});
}

function sameSpot(a: RoutePoint, b: RoutePoint) {
	const rounded = (n: number) => Math.round(n * COORDINATE_FACTOR);
	return (
		rounded(a.latitude) === rounded(b.latitude) && rounded(a.longitude) === rounded(b.longitude)
	);
}

// HikeLinkLine.kt keeps the farthest distinct fix on a run ending
// within half its reach, even when both ends encode to the same spot.
export function anchors(route: readonly RoutePoint[]) {
	const result = new Set<number>();
	for (const { start, end } of routePieceRanges(route)) {
		result.add(start);
		result.add(end - 1);
		const first = route[start],
			last = route[end - 1];
		if (!first || !last) continue;
		let turn = start,
			reach = 0;
		for (let i = start + 1; i < end - 1; i++) {
			const point = route[i];
			if (!point || sameSpot(first, point)) continue;
			const meters = distanceMeters(first, point);
			if (meters > reach) {
				turn = i;
				reach = meters;
			}
		}
		if (sameSpot(first, last) || distanceMeters(first, last) < reach * 0.5) result.add(turn);
	}
	return result;
}
