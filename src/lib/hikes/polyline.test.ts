import { describe, expect, it } from 'vitest';
import {
	COORDINATE_FACTOR,
	decodeCoordinates,
	decodeIntegers,
	encodeCoordinates,
	encodeIntegers,
	fromLinkDigits,
	toLinkDigits
} from './polyline.ts';

/** Google's own example, at five decimals: developers.google.com/maps/documentation/utilities/polylinealgorithm */
const GOOGLE_POINTS = [
	{ latitude: 38.5, longitude: -120.2 },
	{ latitude: 40.7, longitude: -120.95 },
	{ latitude: 43.252, longitude: -126.453 }
];
const GOOGLE_POLYLINE = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
const FIVE_DECIMALS = 1e5;

describe('polyline', () => {
	it('writes Google’s own example', () => {
		expect(encodeCoordinates(GOOGLE_POINTS, FIVE_DECIMALS)).toBe(GOOGLE_POLYLINE);
	});

	it('reads Google’s own example', () => {
		expect(decodeCoordinates(GOOGLE_POLYLINE, 10, FIVE_DECIMALS)).toEqual(GOOGLE_POINTS);
	});

	it('writes one number of a stream as one coordinate of a polyline', () => {
		expect(encodeIntegers([3_850_000])).toBe('_p~iF');
	});

	it('reads back the numbers it wrote, negative and large among them', () => {
		// The last step is the largest seven chunks hold.
		const values = [0, -1, 1, 31, 32, -33, 1_000_000_000, -1_000_000_000, 16_179_869_183];

		expect(decodeIntegers(encodeIntegers(values), 100)).toEqual(values);
	});

	it('reads an empty stream as no numbers', () => {
		expect(decodeIntegers('', 10)).toEqual([]);
	});

	it('writes coordinates at six decimals, and reads them back', () => {
		const coordinates = [
			{ latitude: 47.7165, longitude: 12.8661 },
			{ latitude: -33.856_812_3, longitude: 151.215_297_4 }
		];
		const text = encodeCoordinates(coordinates, COORDINATE_FACTOR);

		expect(decodeCoordinates(text, 10, COORDINATE_FACTOR)).toEqual([
			{ latitude: 47.7165, longitude: 12.8661 },
			{ latitude: -33.856812, longitude: 151.215297 }
		]);
	});

	it.each([
		['a character below the range', 'A B'],
		['a character above the range', '\u007f'],
		['a stream cut off inside a number', '_p~iF~ps|U_'],
		['a number longer than seven chunks', encodeIntegers([17_179_869_184])]
	])('reads %s as no stream', (_, text) => {
		expect(decodeIntegers(text, 100)).toBeNull();
	});

	it('refuses more numbers than it was asked for', () => {
		expect(decodeIntegers(encodeIntegers([1, 2, 3]), 2)).toBeNull();
	});

	it('refuses a sum past what a double holds exactly', () => {
		const largest = encodeIntegers([17_179_869_183]);
		// Enough steps for each of a polyline's two dimensions to pass 2⁵³.
		const values = 1_100_000;

		expect(decodeIntegers(largest.repeat(values), values)).toBeNull();
		expect(decodeCoordinates(largest.repeat(values), values, COORDINATE_FACTOR)).toBeNull();
	});

	it('refuses coordinates with a latitude and no longitude', () => {
		expect(decodeCoordinates(encodeIntegers([1, 2, 3]), 10, COORDINATE_FACTOR)).toBeNull();
	});

	it('refuses coordinates that are no stream', () => {
		expect(decodeCoordinates(' ', 10, COORDINATE_FACTOR)).toBeNull();
	});

	it('refuses more points than it was asked for', () => {
		const point = { latitude: 1, longitude: 2 };
		const text = encodeCoordinates([point, point, point], COORDINATE_FACTOR);

		expect(decodeCoordinates(text, 2, COORDINATE_FACTOR)).toBeNull();
	});

	it('writes a stream in base64url digits for an address, and reads nothing else back', () => {
		const stream = encodeIntegers([0, 1, -1, 31, 32, 1_000_000]);

		expect(toLinkDigits('?@_~')).toBe('ABg_');
		expect(fromLinkDigits(toLinkDigits(stream))).toBe(stream);
		expect(fromLinkDigits('AB+')).toBeNull();
	});
});
