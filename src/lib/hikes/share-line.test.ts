import { describe, expect, it } from 'vitest';
import type { RoutePoint } from './route.ts';
import { encodeLine, readLine } from './share-line.ts';

/** `route` written as a document's line, then read back as the viewer reads one. */
function roundTrip(route: readonly RoutePoint[]): RoutePoint[] {
	return readLine({ ...encodeLine(route) }, 'line').route;
}

describe('share line', () => {
	it('writes a timed line with heights and a pause, and reads it back', () => {
		const route = [
			{ latitude: 47.7165, longitude: 12.8661, elevation: 528, seconds: 0 },
			{ latitude: 47.7177, longitude: 12.8659, elevation: 535.8, seconds: 150 },
			{ latitude: 47.7189, longitude: 12.8655, elevation: 543.3, seconds: 900, startsSegment: true }
		];

		expect(roundTrip(route)).toEqual(route);
	});

	it('writes heights to the decimeter', () => {
		const route = [
			{ latitude: 0, longitude: 0, elevation: 100.04 },
			{ latitude: 0, longitude: 1, elevation: -85.26 }
		];

		expect(roundTrip(route).map((point) => point.elevation)).toEqual([100, -85.3]);
	});

	it('writes no heights and no times for a line missing any', () => {
		const line = encodeLine([
			{ latitude: 0, longitude: 0, elevation: 5, seconds: 0 },
			{ latitude: 0, longitude: 1 }
		]);

		expect([line.elevations, line.seconds]).toEqual([null, null]);
	});

	it('writes no break before the first point', () => {
		const line = encodeLine([
			{ latitude: 0, longitude: 0, startsSegment: true },
			{ latitude: 0, longitude: 1, startsSegment: true }
		]);

		expect(line.breaks).toEqual([1]);
	});
});
