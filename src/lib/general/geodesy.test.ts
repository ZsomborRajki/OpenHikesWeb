import { describe, expect, it } from 'vitest';
import {
	boundsOf,
	continuousLongitudes,
	distanceMeters,
	interpolate,
	isCoordinate,
	longitudeNear,
	pathLengthMeters
} from './geodesy.ts';

/** One degree of a great circle, on the sphere the app measures with. */
const DEGREE_METERS = 111_195.08;

describe('geodesy', () => {
	it('measures a degree of latitude', () => {
		const distance = distanceMeters({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 });

		expect(distance).toBeCloseTo(DEGREE_METERS, 1);
	});

	it('measures nothing between a point and itself', () => {
		const point = { latitude: 47.7165, longitude: 12.852 };

		expect(distanceMeters(point, point)).toBe(0);
	});

	it('crosses the antimeridian the short way', () => {
		const distance = distanceMeters(
			{ latitude: 0, longitude: 179.5 },
			{ latitude: 0, longitude: -179.5 }
		);

		expect(distance).toBeCloseTo(DEGREE_METERS, 1);
	});

	it('measures half the globe as half the globe, whichever way round', () => {
		const distance = distanceMeters({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 180 });

		expect(distance).toBeCloseTo(180 * DEGREE_METERS, 0);
	});

	it('adds up the legs of a path', () => {
		const path = [
			{ latitude: 0, longitude: 0 },
			{ latitude: 1, longitude: 0 },
			{ latitude: 2, longitude: 0 }
		];

		expect(pathLengthMeters(path)).toBeCloseTo(2 * DEGREE_METERS, 1);
	});

	it('gives a path of one point no length', () => {
		expect(pathLengthMeters([{ latitude: 1, longitude: 1 }])).toBe(0);
	});

	it('draws the smallest box around points', () => {
		const bounds = boundsOf([
			{ latitude: 47.7, longitude: 12.9 },
			{ latitude: 47.8, longitude: 12.8 },
			{ latitude: 47.6, longitude: 12.85 }
		]);

		expect(bounds).toEqual({ south: 47.6, west: 12.8, north: 47.8, east: 12.9 });
	});

	it('carries a line on over the antimeridian, either way round, and leaves the rest of it be', () => {
		const east = { latitude: 0, longitude: 179.9 };

		const eastward = continuousLongitudes([east, { latitude: 0, longitude: -179.9 }]);
		const westward = continuousLongitudes([{ latitude: 0, longitude: -179.9 }, east]);

		expect(eastward.map((point) => point.longitude)).toEqual([179.9, expect.closeTo(180.1, 9)]);
		expect(westward.map((point) => point.longitude)).toEqual([-179.9, expect.closeTo(-180.1, 9)]);
		expect(eastward[0]).toBe(east);
	});

	it('keeps every point of a line that never nears the antimeridian as it was', () => {
		const line = [
			{ latitude: 47.7, longitude: 12.8 },
			{ latitude: 47.8, longitude: -12.9 }
		];

		expect(continuousLongitudes(line)).toEqual(line);
		expect(continuousLongitudes([])).toEqual([]);
	});

	it.each([
		[-179.5, 179, 180.5],
		[179.5, -179, -180.5],
		[10, 20, 10],
		[540, 0, 180]
	])(
		'moves longitude %d by whole turns to within half a turn of %d: %d',
		(longitude, reference, near) => {
			expect(longitudeNear(longitude, reference)).toBe(near);
		}
	);

	it('has no box around nothing', () => {
		expect(boundsOf([])).toBeNull();
	});

	it.each([
		[47.7, 12.8, true],
		[90, 180, true],
		[90.1, 0, false],
		[0, -180.1, false],
		[Number.NaN, 0, false],
		[0, Number.POSITIVE_INFINITY, false]
	])('says whether %d, %d is a place on the globe', (latitude, longitude, expected) => {
		expect(isCoordinate(latitude, longitude)).toBe(expected);
	});

	it('finds a point part of the way along a line, straight in latitude and longitude', () => {
		const point = interpolate(
			{ latitude: 47, longitude: 12 },
			{ latitude: 48, longitude: 14 },
			0.25
		);

		expect(point).toEqual({ latitude: 47.25, longitude: 12.5 });
	});

	it('goes the short way round across the antimeridian', () => {
		const from = { latitude: 0, longitude: 179.5 };
		const to = { latitude: 0, longitude: -179.5 };

		expect(interpolate(from, to, 0.25).longitude).toBeCloseTo(179.75, 9);
		expect(interpolate(from, to, 0.5).longitude).toBe(-180);
		expect(interpolate(from, to, 0.75).longitude).toBeCloseTo(-179.75, 9);
	});

	it('holds a fraction outside the line to its ends', () => {
		const from = { latitude: 47, longitude: 12 };
		const to = { latitude: 48, longitude: 14 };

		expect(interpolate(from, to, -1)).toEqual(from);
		expect(interpolate(from, to, 2)).toEqual(to);
	});
});
