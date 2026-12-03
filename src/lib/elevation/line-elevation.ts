//
// What a line with no heights of its own climbs, measured as the iOS app
// measures a drawn trail (CuratedElevation.swift:118-130, 249-338).
//
// The heights are read at up to 200 points spread evenly along the line, its
// two ends among them: a height every 100 m on a 20 km trail, as fine as the
// chart draws, and a true reading at each rather than a finer-looking
// interpolation. A line crossing ground with no heights gets none at all:
// the heights either side of it are not the heights across it.
//
// The samples keep the points they were read at, so whoever holds them can
// tell whether a line is still the line they describe, and a point between
// two samples is given the height on the straight run between them, by its
// distance along the line. A line here is unbroken: one with pauses is a
// recorded hike, which carries heights of its own.
//

import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import { ElevationAccumulator } from './elevation-accumulator.ts';

/** The most points a line is read at (CuratedElevation.swift:118). */
const MAXIMUM_SAMPLES = 200;

/** A line's heights, at the points that were read. */
export interface LineHeights {
	/** How many points the line had. */
	readonly pointCount: number;
	/** The points read, in the line's order, both ends among them. */
	readonly readings: readonly Reading[];
}

/** One point of a line read: where it is in the line, where it was, and its height in meters. */
interface Reading {
	readonly index: number;
	readonly coordinate: Coordinate;
	readonly height: number;
}

/** What a line climbs and drops, and how high and low it goes. */
export interface Climb {
	readonly ascentMeters: number;
	readonly descentMeters: number;
	readonly highestMeters: number;
	readonly lowestMeters: number;
}

/**
 * Evenly spaced indexes into a line of `count` points, the first and the
 * last always among them, and all of them for a line of 200 or fewer
 * (SharedTrailSnapshot.swift:227-237).
 */
export function sampleIndexes(count: number, maximum = MAXIMUM_SAMPLES): number[] {
	if (count <= maximum || maximum <= 1)
		return Array.from({ length: Math.max(0, count) }, (_, i) => i);
	const last = count - 1;
	const step = last / (maximum - 1);
	return Array.from({ length: maximum }, (_, index) => Math.min(Math.round(index * step), last));
}

/**
 * The samples of `line` read at `indexes` as `heights`, or `null` where they
 * make no climb: fewer than two, or one that is no number, which is ground
 * with no height.
 */
export function lineHeights(
	line: readonly Coordinate[],
	indexes: readonly number[],
	heights: readonly number[]
): LineHeights | null {
	if (indexes.length < 2 || heights.length !== indexes.length) return null;
	const readings: Reading[] = [];
	for (const [at, index] of indexes.entries()) {
		const coordinate = line[index];
		const height = heights[at];
		if (coordinate === undefined || height === undefined || !Number.isFinite(height)) return null;
		readings.push({ index, coordinate, height });
	}
	return { pointCount: line.length, readings };
}

/** What the samples climb and drop, by the app's 3 m runs. */
export function climbOf(samples: LineHeights): Climb {
	const accumulator = new ElevationAccumulator();
	for (const { height } of samples.readings) accumulator.record(height);
	return {
		ascentMeters: accumulator.gainMeters,
		descentMeters: accumulator.lossMeters,
		highestMeters: accumulator.maximumMeters ?? 0,
		lowestMeters: accumulator.minimumMeters ?? 0
	};
}

/**
 * A height for every point of `line` from its first sample to its last: the
 * sample's at a sample, and the straight run's between two by distance along
 * the line. `null` when `line` is not the line the samples were read for:
 * another count of points, or a sampled point that has moved.
 */
export function heightsAlong(samples: LineHeights, line: readonly Coordinate[]): number[] | null {
	if (!describes(samples, line)) return null;
	const heights: number[] = [];
	for (const [from, to] of adjacentPairs(samples.readings)) {
		heights[from.index] = from.height;
		fillBetween(heights, line, from, to);
		heights[to.index] = to.height;
	}
	return heights;
}

function describes(samples: LineHeights, line: readonly Coordinate[]): boolean {
	return (
		line.length === samples.pointCount &&
		samples.readings.every(({ index, coordinate }) => {
			const point = line[index];
			return point?.latitude === coordinate.latitude && point.longitude === coordinate.longitude;
		})
	);
}

/** Heights on the points strictly between two readings, by distance along `line` (CuratedElevation.swift:322-334). */
function fillBetween(
	heights: number[],
	line: readonly Coordinate[],
	from: Reading,
	to: Reading
): void {
	const between = line.slice(from.index, to.index + 1);
	const along: number[] = [];
	let total = 0;
	for (const [before, point] of adjacentPairs(between)) {
		total += distanceMeters(before, point);
		along.push(total);
	}
	const steps = to.index - from.index;
	along.slice(0, -1).forEach((meters, offset) => {
		const fraction = total > 0 ? meters / total : (offset + 1) / steps;
		heights[from.index + offset + 1] = from.height + (to.height - from.height) * fraction;
	});
}
