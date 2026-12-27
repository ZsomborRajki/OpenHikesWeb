// TrailStroke.swift and CommunityRouteOutline.swift. Length on the
// ground is measured once, so a cut is the same point on either side.
import { distanceMeters, interpolate, type Coordinate } from '#lib/general/geodesy.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import { projectOntoSegment } from './trail-graph-index.ts';

export interface TrailStroke {
	readonly coordinates: readonly Coordinate[];
	readonly reach: number;
}

export function asStroke(coordinates: readonly Coordinate[], meters: number): TrailStroke | null {
	// TrailStroke.minimumReachMeters. A slipped tap is no line.
	const reach = Number.isFinite(meters) ? Math.max(25, meters) : 25;
	return new StrokeLine(coordinates).length >= reach ? { coordinates, reach } : null;
}

export class StrokeLine {
	readonly points: readonly Coordinate[];
	readonly distances = [0];
	readonly length: number;
	constructor(points: readonly Coordinate[]) {
		this.points = points;
		let length = 0;
		for (const [a, b] of adjacentPairs(points)) {
			length += distanceMeters(a, b);
			this.distances.push(length);
		}
		this.length = length;
	}
	#at(meters: number) {
		let lo = 0,
			hi = this.points.length - 1;
		while (lo < hi) {
			const mid = Math.floor((lo + hi) / 2);
			if (Number(this.distances[mid]) < meters) lo = mid + 1;
			else hi = mid;
		}
		return lo;
	}
	#spot(meters: number, i: number) {
		const a = this.points[i - 1],
			b = this.points[i];
		const start = Number(this.distances[i - 1]),
			end = Number(this.distances[i]);
		if (!a || !b || meters >= end) return b;
		return interpolate(a, b, (meters - start) / (end - start));
	}
	stretch(from: number, to: number) {
		const low = this.#at(from),
			high = this.#at(to);
		const first = this.#spot(from, low),
			last = this.#spot(to, high);
		if (!first || !last || from >= to) return [];
		return [first, ...this.points.slice(this.distances[low] === from ? low + 1 : low, high), last];
	}
	// TrailStrokeMatcher.maximumSamples
	samples(spacing: number, limit = 240) {
		if (!this.length) return this.points.slice(0, 1);
		const count = Math.min(limit - 1, Math.max(1, Math.round(this.length / spacing)));
		return Array.from({ length: count + 1 }, (_, i) => {
			const meters = this.length * (i / count);
			return this.#spot(meters, this.#at(meters));
		}).flatMap((p) => p ?? []);
	}
}

// TrailStrokeMatcher.maximumLoosePoints limits stops, not the shape we
// retain between them. Stop early once this tolerance cannot possibly fit.
export function looseCuts(line: readonly Coordinate[], reach: number) {
	let tolerance = reach;
	let cuts = thin(line, tolerance);
	while (cuts.size > 8) {
		tolerance *= 1.5;
		cuts = thin(line, tolerance);
	}
	return [...cuts].sort((a, b) => a - b);
}
function thin(line: readonly Coordinate[], tolerance: number) {
	const last = line.length - 1;
	const cuts = new Set([0, last]);
	const stack: [number, number][] = [[0, last]];
	for (let span = stack.pop(); span && cuts.size <= 8; span = stack.pop()) {
		const [lo, hi] = span;
		const a = line[lo],
			b = line[hi];
		if (!a || !b) continue;
		let off = tolerance,
			cut = lo;
		for (let i = lo + 1; i < hi; i++) {
			const point = line[i];
			if (!point) continue;
			const { offRouteMeters } = projectOntoSegment(point, a, b);
			if (offRouteMeters > off) {
				off = offRouteMeters;
				cut = i;
			}
		}
		if (cut > lo) {
			cuts.add(cut);
			stack.push([lo, cut], [cut, hi]);
		}
	}
	return cuts;
}
