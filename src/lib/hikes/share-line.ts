//
// The `line` of a share document: its four fields read together, because
// each stream must hold one value for every point, and built into the route
// the viewer draws. `share-document.ts` has the rules; this is their code.
//

import { isCoordinate } from '#lib/general/geodesy.ts';
import { arrayAt, fail, optionalRawStringAt, rawStringAt, type Fields } from './document-fields.ts';
import {
	COORDINATE_FACTOR,
	decodeCoordinates,
	decodeIntegers,
	encodeCoordinates,
	encodeIntegers
} from './polyline.ts';
import type { RoutePoint } from './route.ts';

/** The line as the document writes it. */
export interface ShareLine {
	readonly points: string;
	readonly elevations: string | null;
	readonly seconds: string | null;
	readonly breaks: readonly number[];
}

/** The most points a line may hold. A 512 KiB document holds fewer anyway. */
export const MAXIMUM_POINTS = 150_000;

const DECIMETERS_PER_METER = 10;
/** Lower than the Dead Sea's shore, higher than Everest: a height outside is no height. */
const LOWEST_DECIMETERS = -1_000 * DECIMETERS_PER_METER;
const HIGHEST_DECIMETERS = 10_000 * DECIMETERS_PER_METER;

/** The line's fields, checked against each other, and the route they describe. */
export function readLine(fields: Fields, path: string): { line: ShareLine; route: RoutePoint[] } {
	const points = rawStringAt(fields, 'points', path);
	const elevations = optionalRawStringAt(fields, 'elevations', path);
	const seconds = optionalRawStringAt(fields, 'seconds', path);

	const coordinates = decodeCoordinates(points, MAXIMUM_POINTS, COORDINATE_FACTOR);
	if (coordinates === null) fail(`${path}.points`, 'is not a polyline');
	if (coordinates.length < 2) fail(`${path}.points`, 'has fewer than two points');
	if (!coordinates.every(({ latitude, longitude }) => isCoordinate(latitude, longitude))) {
		fail(`${path}.points`, 'has a point off the globe');
	}
	const count = coordinates.length;
	const heights = elevations === null ? null : stream(elevations, count, `${path}.elevations`);
	if (heights?.some((height) => height < LOWEST_DECIMETERS || height > HIGHEST_DECIMETERS)) {
		fail(`${path}.elevations`, 'has a height no place on Earth has');
	}
	const clock = seconds === null ? null : stream(seconds, count, `${path}.seconds`);
	if (clock !== null && !isNeverDecreasing(clock)) {
		fail(`${path}.seconds`, 'runs backwards or starts before zero');
	}
	const breaks = readBreaks(fields, path, count);

	const starts = new Set(breaks);
	const route = coordinates.map((coordinate, index): RoutePoint => {
		const height = heights?.[index];
		const time = clock?.[index];
		return {
			...coordinate,
			...(height === undefined ? {} : { elevation: height / DECIMETERS_PER_METER }),
			...(time === undefined ? {} : { seconds: time }),
			...(starts.has(index) ? { startsSegment: true } : {})
		};
	});
	return { line: { points, elevations, seconds, breaks }, route };
}

/** `route` as the document writes it: what the fixtures and the suites build documents with. */
export function encodeLine(route: readonly RoutePoint[]): ShareLine {
	const heights = route.map((point) => point.elevation);
	const clock = route.map((point) => point.seconds);
	return {
		points: encodeCoordinates(route, COORDINATE_FACTOR),
		elevations: allDefined(heights)
			? encodeIntegers(heights.map((height) => Math.round(height * DECIMETERS_PER_METER)))
			: null,
		seconds: allDefined(clock) ? encodeIntegers(clock) : null,
		breaks: route.flatMap((point, index) =>
			point.startsSegment === true && index > 0 ? [index] : []
		)
	};
}

/** One value for each of `count` points, or the reason it is not. */
function stream(text: string, count: number, path: string): number[] {
	const values = decodeIntegers(text, count);
	if (values === null) fail(path, 'is not an integer stream, or is longer than the line');
	if (values.length !== count) fail(path, 'is shorter than the line');
	return values;
}

function allDefined(values: (number | undefined)[]): values is number[] {
	return values.every((value) => value !== undefined);
}

function isNeverDecreasing(values: readonly number[]): boolean {
	let previous = 0;
	for (const value of values) {
		if (value < previous) return false;
		previous = value;
	}
	return true;
}

/** Ascending point indexes, each of a point that has one before it. */
function readBreaks(fields: Fields, path: string, count: number): number[] {
	const values = arrayAt(fields, 'breaks', path);
	let previous = 0;
	return values.map((value) => {
		if (typeof value !== 'number' || !Number.isInteger(value)) {
			fail(`${path}.breaks`, 'has an entry that is not a whole number');
		}
		if (value <= previous || value >= count) {
			fail(`${path}.breaks`, 'is not ascending within the line');
		}
		previous = value;
		return value;
	});
}
