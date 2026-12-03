//
// Whether a line is a loop, goes out and comes back the way it went, or ends
// somewhere else: the iOS app's `RouteShape` (RouteShape.swift), which Edit
// Route's whole-route menu is offered by.
//
// Two ends that meet are not enough. The second half of the line is laid
// over the first, and the walk is out and back when at least half of that
// second half runs back along ground the first half covered: within a cell
// or so of it, heading the other way. Both halves are sampled at one spacing
// along their length, so a stretch recorded once a second and one recorded
// every 25 m weigh what they measure. And a pause that carried the hiker
// further than a loop's two ends may be apart, down by cable car or back in
// a shuttle, leaves the line no shape at all.
//

import {
	distanceMeters,
	EARTH_RADIUS_METERS,
	shortestLongitudeDelta,
	type Coordinate
} from '#lib/general/geodesy.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import type { EditPoint } from './edit-point.ts';
import { at } from './route-trim.ts';

export type RouteShape = 'loop' | 'outAndBack' | 'pointToPoint';

/** How far apart a line's two ends may be for it to have come back (RouteShape.swift:102). */
export const CLOSING_TOLERANCE_METERS = 150;
/** The share of the way back that has to run along the way out (RouteShape.swift:105). */
const RETRACED_SHARE = 0.5;
/** How far apart the samples are, where the line is short enough (RouteShape.swift:108). */
const SAMPLE_SPACING_METERS = 10;
/** The most samples one line is cut into (RouteShape.swift:111). */
const MAXIMUM_SAMPLES = 20_000;
/** A cell of the grid, in spacings (RouteShape.swift:114). */
const CELL_SPACINGS = 2;
/** Compass sectors a heading falls in, and those a way back runs in (RouteShape.swift:221-224). */
const SECTORS = 8;
const AGAINST_STEPS = [3, 4, 5];

interface Offset {
	readonly x: number;
	readonly y: number;
}

/** The shape of `route`, or `null` for a line too slight to have one, or one a pause moved. */
export function shapeOf(route: readonly EditPoint[]): RouteShape | null {
	let previous: EditPoint | undefined;
	for (const point of route) {
		// A pause on the first point opens no leg (TrailRuns.swift:113).
		const moved =
			previous !== undefined &&
			point.startsSegment === true &&
			!(distanceMeters(previous, point) <= CLOSING_TOLERANCE_METERS);
		if (moved) return null;
		previous = point;
	}
	return shapeOfLine(route);
}

/** The shape of the line through `coordinates` alone (RouteShape.swift:137-173). */
function shapeOfLine(coordinates: readonly Coordinate[]): RouteShape | null {
	const start = coordinates[0];
	const end = coordinates.at(-1);
	if (start === undefined || end === undefined || coordinates.length < 2) return null;
	const gap = distanceMeters(start, end);
	if (!Number.isFinite(gap)) return null;
	if (gap > CLOSING_TOLERANCE_METERS) return 'pointToPoint';
	const line = coordinates
		.map((coordinate) => localOffset(start, coordinate))
		.filter(({ x, y }) => Number.isFinite(x) && Number.isFinite(y));
	const reach = line.reduce((farthest, { x, y }) => Math.max(farthest, Math.hypot(x, y)), 0);
	if (!(reach > CLOSING_TOLERANCE_METERS)) return null;

	let length = 0;
	for (const [from, to] of adjacentPairs(line)) length += Math.hypot(to.x - from.x, to.y - from.y);
	const spacing = Math.max(SAMPLE_SPACING_METERS, length / MAXIMUM_SAMPLES);
	const samples = samplesAlong(line, spacing);
	// The way back holds the later half, and so one sample at least: the line's first.
	const half = Math.floor(samples.length / 2);
	return retracedCount(samples, half, spacing * CELL_SPACINGS) >=
		(samples.length - half) * RETRACED_SHARE
		? 'outAndBack'
		: 'loop';
}

/** How many samples of the way back, from `half` on, run back over the way out. */
function retracedCount(samples: readonly Offset[], half: number, cellSize: number): number {
	const covered = new Map<string, number>();
	for (let index = 0; index < half; index++) {
		const key = cellKey(cellOf(at(samples, index), cellSize));
		covered.set(key, (covered.get(key) ?? 0) | sectorBit(heading(index, samples)));
	}
	let retraced = 0;
	for (let index = half; index < samples.length; index++) {
		const against = againstOf(heading(index, samples));
		const [column, row] = cellOf(at(samples, index), cellSize);
		if (anyAround(column, row, (key) => ((covered.get(key) ?? 0) & against) !== 0)) retraced++;
	}
	return retraced;
}

/** Whether `isMatch` holds for the cell at `column`, `row` or one of the eight around it. */
function anyAround(column: number, row: number, isMatch: (key: string) => boolean): boolean {
	for (let columnStep = -1; columnStep <= 1; columnStep++) {
		for (let rowStep = -1; rowStep <= 1; rowStep++) {
			if (isMatch(cellKey([column + columnStep, row + rowStep]))) return true;
		}
	}
	return false;
}

/** One point every `spacing` meters along `line`, a line of one point or more, its first included (RouteShape.swift:186-210). */
function samplesAlong(line: readonly Offset[], spacing: number): Offset[] {
	const samples = [at(line, 0)];
	let untilNext = spacing;
	for (const [from, to] of adjacentPairs(line)) {
		const legLength = Math.hypot(to.x - from.x, to.y - from.y);
		if (!(legLength > 0)) continue;
		while (untilNext <= legLength) {
			const fraction = untilNext / legLength;
			samples.push({
				x: from.x + (to.x - from.x) * fraction,
				y: from.y + (to.y - from.y) * fraction
			});
			untilNext += spacing;
		}
		untilNext -= legLength;
	}
	return samples;
}

/** The sector the line heads in at `index`, from the sample before it to the one after. */
function heading(index: number, samples: readonly Offset[]): number {
	const from = at(samples, Math.max(index - 1, 0));
	const to = at(samples, Math.min(index + 1, samples.length - 1));
	const turn = (Math.atan2(to.y - from.y, to.x - from.x) + Math.PI) / (2 * Math.PI);
	return Math.floor(turn * SECTORS);
}

/** The sectors, as bits, a line heading in `sector` meets a line coming back in. */
function againstOf(sector: number): number {
	return AGAINST_STEPS.reduce((bits, step) => bits | sectorBit(sector + step), 0);
}

/** One sector as a bit, wrapped round the compass. */
function sectorBit(sector: number): number {
	return 1 << (((sector % SECTORS) + SECTORS) % SECTORS);
}

function cellOf({ x, y }: Offset, size: number): readonly [number, number] {
	return [Math.floor(x / size), Math.floor(y / size)];
}

function cellKey([column, row]: readonly [number, number]): string {
	return `${String(column)},${String(row)}`;
}

/** Meters east and north of `origin`, on its tangent plane (RouteGeometry.localOffset). */
function localOffset(origin: Coordinate, coordinate: Coordinate): Offset {
	const radians = Math.PI / 180;
	return {
		x:
			shortestLongitudeDelta(coordinate.longitude - origin.longitude) *
			radians *
			EARTH_RADIUS_METERS *
			Math.cos(origin.latitude * radians),
		y: (coordinate.latitude - origin.latitude) * radians * EARTH_RADIUS_METERS
	};
}
