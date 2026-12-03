import { describe, expect, it } from 'vitest';
import type { Coordinate } from '#lib/general/geodesy.ts';
import type { RoutePoint } from '../route.ts';
import { offRouteMeters, sharedOut } from './track-split.ts';

/** About a meter, in degrees of latitude. */
const METER = 1 / 111_195;

/** `longitude` between -180° and 180°, as a file writes one. */
function onGlobe(longitude: number): number {
	return ((((longitude + 180) % 360) + 360) % 360) - 180;
}

/** Numbers that look random, the same each run. */
function numbers(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
		return state / 2_147_483_648;
	};
}

/** A walk wandering from `start`, `count` legs of up to `stride` meters, now and then a long one or a pause. */
function wander(start: Coordinate, count: number, stride: number, seed: number): RoutePoint[] {
	const next = numbers(seed);
	const scale = Math.cos((start.latitude * Math.PI) / 180);
	let { latitude, longitude } = start;
	return Array.from({ length: count }, (_, index) => {
		const length = (next() < 0.01 ? 40 : 1) * stride * next();
		const heading = next() * 2 * Math.PI;
		latitude += Math.cos(heading) * length * METER;
		longitude += (Math.sin(heading) * length * METER) / scale;
		const point = { latitude, longitude: onGlobe(longitude) };
		return index > 0 && next() < 0.01 ? { ...point, startsSegment: true } : point;
	});
}

/** `count` waypoints scattered over a square `meters` wide from `corner`. */
function scattered(corner: Coordinate, count: number, meters: number, seed: number): Coordinate[] {
	const next = numbers(seed);
	const scale = Math.cos((corner.latitude * Math.PI) / 180);
	return Array.from({ length: count }, () => ({
		latitude: corner.latitude + next() * meters * METER,
		longitude: onGlobe(corner.longitude + (next() * meters * METER) / scale)
	}));
}

/** What sharing out gives when every piece of every line is measured. */
function measuredWhole(
	items: readonly Coordinate[],
	routes: readonly (readonly RoutePoint[])[]
): Coordinate[][] {
	const shared = routes.map((): Coordinate[] => []);
	for (const item of items) {
		const meters = routes.map((route) => offRouteMeters(item, route));
		const nearest = Math.min(...meters);
		if (nearest <= 50) shared[meters.indexOf(nearest)]?.push(item);
	}
	return shared;
}

describe('waypoints shared out among a file’s lines', () => {
	it('answers as measuring every piece of every line does, near and far, across the antimeridian too', () => {
		const corners = [
			{ latitude: 47.6, longitude: 12.9 },
			{ latitude: -16.8, longitude: 179.999 },
			{ latitude: 78.2, longitude: 15.6 }
		];
		for (const [seed, corner] of corners.entries()) {
			// Small enough that measuring the whole, the slow way, stays well inside
			// the time a test gets on a shared runner under coverage.
			const routes = [1, 2, 3].map((line) => wander(corner, 500, 25, seed * 10 + line));
			const items = scattered(
				{ latitude: corner.latitude - 0.002, longitude: corner.longitude - 0.002 },
				400,
				600,
				seed
			);

			const whole = measuredWhole(items, routes);
			expect(whole.flat().length).toBeGreaterThan(100);
			expect(sharedOut(items, routes, 500)).toEqual(whole);
		}
	});

	it('measures a line that spans half a turn whole, keeps to the most a line takes, and gives an empty file’s none', () => {
		const around: RoutePoint[] = [0, 60, 120, 180, 240].map((longitude) => ({
			latitude: 0,
			longitude
		}));
		const onIt = [0, 0.0001, 0.0002].map((longitude) => ({ latitude: 0, longitude }));

		expect(sharedOut(onIt, [around], 2)).toEqual([onIt.slice(0, 2)]);
		expect(sharedOut([], [around], 2)).toEqual([[]]);
		expect(sharedOut(onIt, [[]], 2)).toEqual([[]]);
	});

	it('shares thousands of waypoints out among long recordings of one valley without measuring each whole', () => {
		const corner = { latitude: 47.6, longitude: 12.9 };
		const routes = [1, 2, 3].map((line) => wander(corner, 20_000, 3, line));
		const items = scattered(corner, 3000, 600, 7);
		const began = performance.now();

		const shared = sharedOut(items, routes, 3000);

		// Measured whole, this took some fourteen seconds.
		expect(performance.now() - began).toBeLessThan(2000);
		expect(shared.flat().length).toBeGreaterThan(0);
	});
});
