import { describe, expect, it } from 'vitest';
import { EQUATOR_ROUTE, HUNDREDTH_OF_A_DEGREE_METERS } from './route.fixtures.ts';
import { legMeters, routeLengthMeters } from './route-statistics.ts';

describe('routeLengthMeters', () => {
	it('measures the length of the line', () => {
		expect(routeLengthMeters(EQUATOR_ROUTE)).toBeCloseTo(2 * HUNDREDTH_OF_A_DEGREE_METERS, 1);
	});

	it('gives the gap before a new segment no length', () => {
		const route = [
			{ latitude: 0, longitude: 0 },
			{ latitude: 0, longitude: 0.01 },
			{ latitude: 10, longitude: 10, startsSegment: true },
			{ latitude: 10, longitude: 10.01 }
		];

		const withoutTheGap = routeLengthMeters(route.slice(0, 2)) + routeLengthMeters(route.slice(2));

		expect(routeLengthMeters(route)).toBeCloseTo(withoutTheGap, 6);
	});

	it('measures a leg that starts a segment as nothing', () => {
		const leg = legMeters(
			{ latitude: 0, longitude: 0 },
			{ latitude: 1, longitude: 1, startsSegment: true }
		);

		expect(leg).toBe(0);
	});

	it('measures a route of one point as nothing', () => {
		expect(routeLengthMeters([{ latitude: 3, longitude: 4 }])).toBe(0);
	});
});
