//
// Google's encoded-polyline algorithm, as the share document uses it: for
// the line's coordinates at six decimals, and on its own for any stream of
// whole numbers (the heights in decimeters, the seconds since the start).
//
// Each value is written as its difference from the value before it in the
// same dimension (latitude from latitude, longitude from longitude; the
// first from zero), zig-zagged so a small negative is a small positive, and
// cut into five-bit chunks from the low end. Every chunk but the last
// carries 0x20, and each is written as the character 63 above it. The iOS
// app's `CommunityRouteOutline` encoder is the same algorithm at five
// decimals.
//
// The decoder reads text a stranger wrote. It answers `null` for anything
// that is not a stream, and it does its arithmetic in doubles rather than in
// JavaScript's 32-bit bitwise operators, so no value can wrap around.
//

import type { Coordinate } from '#lib/general/geodesy.ts';

/** Six decimals of a degree: about ten centimeters on the ground. */
export const COORDINATE_FACTOR = 1e6;

const CHARACTER_OFFSET = 63;
const CHUNK_SIZE = 32;
const CONTINUES = 0x20;
/** Seven chunks: 35 bits, more than any difference the document holds. */
const MAXIMUM_CHUNKS = 7;
/** The base64url digits, in the order of the six-bit values they write. */
const LINK_DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** `values` as one stream: each a whole number. */
export function encodeIntegers(values: readonly number[]): string {
	let text = '';
	let previous = 0;
	for (const value of values) {
		text += encodeDifference(value - previous);
		previous = value;
	}
	return text;
}

/**
 * The whole numbers in `text`, or `null` when it is not a stream of them or
 * holds more than `limit`.
 */
export function decodeIntegers(text: string, limit: number): number[] | null {
	const differences = readDifferences(text, limit);
	if (differences === null) return null;
	const values: number[] = [];
	let total = 0;
	for (const difference of differences) {
		total += difference;
		if (!Number.isSafeInteger(total)) return null;
		values.push(total);
	}
	return values;
}

/** `coordinates` as a polyline, each degree multiplied by `factor` and rounded. */
export function encodeCoordinates(coordinates: readonly Coordinate[], factor: number): string {
	let text = '';
	let [previousLatitude, previousLongitude] = [0, 0];
	for (const { latitude, longitude } of coordinates) {
		const [scaledLatitude, scaledLongitude] = [
			Math.round(latitude * factor),
			Math.round(longitude * factor)
		];
		text += encodeDifference(scaledLatitude - previousLatitude);
		text += encodeDifference(scaledLongitude - previousLongitude);
		[previousLatitude, previousLongitude] = [scaledLatitude, scaledLongitude];
	}
	return text;
}

/**
 * The coordinates in a polyline written at `factor`, or `null` when the text
 * is not one or holds more than `limit` points. Whether each is a place on
 * the globe is the caller's to judge.
 */
export function decodeCoordinates(
	text: string,
	limit: number,
	factor: number
): Coordinate[] | null {
	const differences = readDifferences(text, limit * 2);
	if (differences === null || differences.length % 2 !== 0) return null;
	const coordinates: Coordinate[] = [];
	let [latitude, longitude] = [0, 0];
	// Latitudes at the even places, longitudes at the odd.
	for (const [index, difference] of differences.entries()) {
		if (index % 2 === 0) {
			latitude += difference;
			continue;
		}
		longitude += difference;
		if (!Number.isSafeInteger(latitude) || !Number.isSafeInteger(longitude)) return null;
		coordinates.push({ latitude: latitude / factor, longitude: longitude / factor });
	}
	return coordinates;
}

/**
 * `polyline` with each character written as the base64url digit of its
 * six-bit value (A–Z, a–z, 0–9, "-", "_") instead of as the character 63
 * above it: what a page's address carries, since no address bar, messenger
 * or mail client escapes a base64url digit or cuts a link at one, and they
 * do the polyline's own `\`, `` ` ``, `|` and `{`.
 */
export function toLinkDigits(polyline: string): string {
	return Array.from(polyline, (character) =>
		LINK_DIGITS.charAt(character.charCodeAt(0) - CHARACTER_OFFSET)
	).join('');
}

/** The polyline `digits` write, or `null` for a character that is no base64url digit. */
export function fromLinkDigits(digits: string): string | null {
	let polyline = '';
	for (const digit of digits) {
		const value = LINK_DIGITS.indexOf(digit);
		if (value < 0) return null;
		polyline += String.fromCharCode(value + CHARACTER_OFFSET);
	}
	return polyline;
}

function encodeDifference(difference: number): string {
	let remaining = difference < 0 ? -2 * difference - 1 : 2 * difference;
	let text = '';
	while (remaining >= CONTINUES) {
		text += String.fromCharCode(((remaining % CHUNK_SIZE) | CONTINUES) + CHARACTER_OFFSET);
		remaining = Math.floor(remaining / CHUNK_SIZE);
	}
	return text + String.fromCharCode(remaining + CHARACTER_OFFSET);
}

/** Every difference in `text`, or `null` when it is no stream or holds more than `limit`. */
function readDifferences(text: string, limit: number): number[] | null {
	const differences: number[] = [];
	let position = 0;
	while (position < text.length) {
		if (differences.length === limit) return null;
		const read = readDifference(text, position);
		if (read === null) return null;
		differences.push(read.difference);
		position = read.next;
	}
	return differences;
}

/** One difference starting at `position`, and where the next one starts. */
function readDifference(
	text: string,
	position: number
): { difference: number; next: number } | null {
	let zigZagged = 0;
	let scale = 1;
	for (let chunks = 0; chunks < MAXIMUM_CHUNKS; chunks++) {
		const code = text.charCodeAt(position + chunks) - CHARACTER_OFFSET;
		// Past the end, or a character no encoder writes.
		if (!(code >= 0 && code < 2 * CONTINUES)) return null;
		zigZagged += (code % CONTINUES) * scale;
		scale *= CHUNK_SIZE;
		if (code < CONTINUES) {
			const difference = zigZagged % 2 === 0 ? zigZagged / 2 : -(zigZagged + 1) / 2;
			return { difference, next: position + chunks + 1 };
		}
	}
	return null;
}
