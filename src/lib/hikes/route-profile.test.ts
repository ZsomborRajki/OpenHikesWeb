import { describe, expect, it } from 'vitest';
import { profileStretch, routeProfile, sampleAt, type RouteProfile } from './route-profile.ts';
import { EQUATOR_ROUTE, HUNDREDTH_OF_A_DEGREE_METERS } from './route.fixtures.ts';

function equatorProfile(): RouteProfile {
	const profile = routeProfile(EQUATOR_ROUTE);
	if (profile === null) throw new Error('The fixture route has heights.');
	return profile;
}

describe('routeProfile', () => {
	it('keeps bends and interpolates both ends of a backward selection', () => {
		const profile = equatorProfile();
		const part = profileStretch(profile, profile.endMeters * 0.75, profile.endMeters * 0.25);
		expect(part.minimumMeters).toBeCloseTo(150);
		expect(part.maximumMeters).toBe(200);
		expect(part.samples).toHaveLength(3);
		expect(part.samples.at(-1)?.coordinate.longitude).toBeCloseTo(0.015);
	});
	it('resumes at the far side of a pause on the left edge of a selection', () => {
		const profile = routeProfile([
			{ latitude: 0, longitude: 0, elevation: 10 },
			{ latitude: 0, longitude: 0.01, elevation: 20 },
			{ latitude: 1, longitude: 0.01, elevation: 90, startsSegment: true },
			{ latitude: 1, longitude: 0.02, elevation: 100 }
		]);
		const pause = profile?.samples[1];
		if (!pause) throw new Error('The route has a pause.');
		const part = profileStretch(profile, pause.distanceMeters, profile.endMeters);
		expect(sampleAt(part, pause.distanceMeters + 1).coordinate.latitude).toBe(1);
	});

	it('starts elapsed time at the first remaining stamp and keeps that origin while zoomed', () => {
		const profile = routeProfile([
			{ latitude: 0, longitude: 0, elevation: 10, seconds: 3600 },
			{ latitude: 0, longitude: 1, elevation: 15, seconds: 4500 },
			{ latitude: 0, longitude: 2, elevation: 10, seconds: 5400 }
		]);
		if (!profile) throw new Error('The remaining half hour has a profile.');
		expect(sampleAt(profile, 0).seconds).toBe(0);
		expect(sampleAt(profile, profile.endMeters).seconds).toBe(1800);
		const zoomed = profileStretch(profile, profile.endMeters / 2, profile.endMeters);
		expect(sampleAt(zoomed, zoomed.startMeters).seconds).toBe(900);
	});

	it('interpolates the clock only along timed legs, keeping the pause at one distance', () => {
		const profile = routeProfile([
			{ latitude: 0, longitude: 0, elevation: 0, seconds: 0 },
			{ latitude: 0, longitude: 1, elevation: 10, seconds: 100 },
			{ latitude: 0, longitude: 2, elevation: 15, startsSegment: true, seconds: 300 },
			{ latitude: 0, longitude: 3, elevation: 5, seconds: 400 },
			{ latitude: 0, longitude: 4, elevation: 0 },
			{ latitude: 0, longitude: 5, elevation: 10, seconds: 900 }
		]);
		const pause = profile?.samples[1];
		if (!pause) throw new Error('The route has a pause.');
		const d = pause.distanceMeters;
		expect(sampleAt(profile, d / 2).seconds).toBeCloseTo(50);
		expect(sampleAt(profile, d).seconds).toBe(100);
		expect(sampleAt(profile, 1.5 * d).seconds).toBeCloseTo(350);
		expect(sampleAt(profile, 2.5 * d).seconds).toBeUndefined();
		expect(sampleAt(profile, profile.endMeters).seconds).toBe(900);
	});

	it('indexes the points that carry a height by their distance along the route', () => {
		const profile = equatorProfile();

		expect(profile.samples.map((sample) => sample.elevationMeters)).toEqual([100, 200, 150]);
		expect(profile.startMeters).toBe(0);
		expect(profile.endMeters).toBeCloseTo(2 * HUNDREDTH_OF_A_DEGREE_METERS, 1);
		expect(profile.minimumMeters).toBe(100);
		expect(profile.maximumMeters).toBe(200);
	});

	it('runs from the first height to the last, measured from the start of the route', () => {
		const profile = routeProfile([
			{ latitude: 0, longitude: 0 },
			{ latitude: 0, longitude: 0.01, elevation: 300 },
			{ latitude: 0, longitude: 0.02, elevation: 320 },
			{ latitude: 0, longitude: 0.03 }
		]);

		expect(profile?.samples.map((sample) => sample.elevationMeters)).toEqual([300, 320]);
		expect(profile?.startMeters).toBeCloseTo(HUNDREDTH_OF_A_DEGREE_METERS, 1);
		expect(profile?.endMeters).toBeCloseTo(2 * HUNDREDTH_OF_A_DEGREE_METERS, 1);
	});

	it('gives a point without a height the one the line between its neighbors has there', () => {
		const profile = routeProfile([
			{ latitude: 0, longitude: 0, elevation: 300 },
			{ latitude: 0, longitude: 0.01 },
			{ latitude: 0, longitude: 0.02, elevation: Number.NaN },
			{ latitude: 0, longitude: 0.04, elevation: 340 }
		]);

		const heights = profile?.samples.map((sample) => sample.elevationMeters) ?? [];
		expect(heights).toHaveLength(4);
		expect(heights[1]).toBeCloseTo(310, 6);
		expect(heights[2]).toBeCloseTo(320, 6);
		expect(profile?.minimumMeters).toBe(300);
		expect(profile?.maximumMeters).toBe(340);
	});

	it('follows the route round a bend whose point has no height', () => {
		const profile = routeProfile([
			{ latitude: 0, longitude: 0, elevation: 100 },
			{ latitude: 0.01, longitude: 0.01 },
			{ latitude: 0, longitude: 0.02, elevation: 300 }
		]);
		if (profile === null) throw new Error('The route has two heights.');

		const halfway = sampleAt(profile, profile.endMeters / 2);

		expect(halfway.coordinate.latitude).toBeCloseTo(0.01, 6);
		expect(halfway.coordinate.longitude).toBeCloseTo(0.01, 6);
		expect(halfway.elevationMeters).toBeCloseTo(200, 3);
	});

	it('finds the extremes of a route of more points than a function takes arguments', () => {
		// About 125,000 in V8, and a day's recording at a point a second is longer.
		const route = Array.from({ length: 150_000 }, (_, index) => ({
			latitude: 0,
			longitude: index / 1_000_000,
			elevation: index % 500
		}));

		const profile = routeProfile(route);

		expect(profile?.minimumMeters).toBe(0);
		expect(profile?.maximumMeters).toBe(499);
	});

	it.each([
		['no heights', [{ latitude: 0, longitude: 0 }]],
		['one height', [{ latitude: 0, longitude: 0, elevation: 100 }]],
		['no points', []]
	])('has no profile for a route with %s', (_, route) => {
		expect(routeProfile(route)).toBeNull();
	});

	it('reads the route between two samples', () => {
		const sample = sampleAt(equatorProfile(), HUNDREDTH_OF_A_DEGREE_METERS / 2);

		expect(sample.elevationMeters).toBeCloseTo(150, 3);
		expect(sample.coordinate.latitude).toBe(0);
		expect(sample.coordinate.longitude).toBeCloseTo(0.005, 6);
	});

	it('reads the route between two samples across the antimeridian, where the line is', () => {
		const profile = routeProfile([
			{ latitude: 0, longitude: 179.995, elevation: 100 },
			{ latitude: 0, longitude: -179.995, elevation: 200 }
		]);
		if (profile === null) throw new Error('Two heights make a profile.');

		const sample = sampleAt(profile, profile.endMeters / 2);

		expect(profile.endMeters).toBeCloseTo(HUNDREDTH_OF_A_DEGREE_METERS, 1);
		expect(sample.coordinate.longitude).toBeCloseTo(180, 9);
	});

	it('answers with a sample when asked for its own distance', () => {
		const profile = equatorProfile();
		const middle = profile.samples[1];

		expect(sampleAt(profile, middle?.distanceMeters ?? Number.NaN)).toEqual(middle);
	});

	it('gives a point between two heights at one place the first of them', () => {
		const profile = routeProfile([
			{ latitude: 0, longitude: 0, elevation: 100 },
			{ latitude: 0, longitude: 0 },
			{ latitude: 0, longitude: 0, elevation: 120 }
		]);

		expect(profile?.samples.map((sample) => sample.elevationMeters)).toEqual([100, 100, 120]);
	});

	it('answers with an end for a distance off that end', () => {
		const profile = equatorProfile();

		expect(sampleAt(profile, -50)).toEqual(profile.samples[0]);
		expect(sampleAt(profile, 1_000_000)).toEqual(profile.samples[2]);
	});
});
