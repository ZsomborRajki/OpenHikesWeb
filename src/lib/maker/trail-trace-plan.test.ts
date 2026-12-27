import { drawingFragment, readDrawing } from './drawing-link.ts';
import { describe, expect, it } from 'vitest';
import { EARTH_RADIUS_METERS, pathLengthMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { KINDS } from '#lib/places/place-square.ts';
import { ridge, ground, stroke } from '#lib/routing/trail-stroke.fixtures.ts';
import { goldenRouter, ROUTER_LEGS } from '#lib/routing/trail-leg-router.fixtures.ts';
import { placeTrace } from './trail-trace-plan.ts';
import { strokeCorridor, traceStroke, type Trace } from './trail-stroke-tracer.ts';
import { draftOf, EMPTY_DRAFT, stopAt, lineMeters, routeCoordinates } from './trail-draft.ts';

function line(meters: number) {
	return Array.from({ length: meters / 100 + 1 }, (_, i) =>
		ridge(47.7 + (i * 100 * 180) / (Math.PI * EARTH_RADIUS_METERS))
	);
}
function hut(name: string, meters: number, off = 5) {
	const p = ridge(47.722);
	return {
		meters,
		off,
		place: {
			...p,
			name,
			id: name,
			kind: KINDS[0],
			tags: new Map<string, string>(),
			box: { north: p.latitude, south: p.latitude, west: p.longitude, east: p.longitude }
		}
	};
}
function draw(points: Coordinate[], passed: Trace['passed'] = [], before = EMPTY_DRAFT) {
	let id = 0;
	return placeTrace(
		before,
		{ coordinates: points, reach: 40 },
		{ pieces: [{ matched: true, coordinates: points }], passed, incomplete: false },
		() => String(id++)
	);
}
function draft(...points: Coordinate[]) {
	return draftOf(
		points.map((p, i) => stopAt('id' + String(i), p)),
		EMPTY_DRAFT
	);
}

describe('TrailTracePlan and TrailStrokeTracer', () => {
	it('keeps the matched walk between its two ends', () => {
		const points = line(2000);
		const result = draw(points);
		expect(result.stops).toHaveLength(2);
		expect(result.legs[0]?.coordinates).toEqual(points);
		expect(draw([])).toBe(EMPTY_DRAFT);
		expect(draw([ridge(47.7)])).toBe(EMPTY_DRAFT);
	});
	it('stops at the place on the walk and keeps both pieces whole', () => {
		const result = draw(line(2000), [hut('Saddle Hut', 850)]);
		expect(result.stops.map((s) => s.name)).toEqual(['', 'Saddle Hut', '']);
		expect(result.legs[0]?.distanceMeters).toBeCloseTo(850, 1);
		expect(result.legs[0]?.coordinates.at(-1)).toEqual(result.legs[1]?.coordinates[0]);
		expect(lineMeters(result)).toBeCloseTo(2000, 1);
	});
	it('passes unnamed, distant, repeated and closely spaced places', () => {
		const result = draw(line(4000), [
			hut('Car Park', 60),
			hut('', 500),
			hut('Mill', 1000),
			hut('Spring', 1100),
			hut('Far', 1500, 80),
			hut('Brook', 2000),
			hut('Brook', 3000),
			hut('Cross', 3950)
		]);
		expect(result.stops.map((s) => s.name)).toEqual(['', 'Mill', 'Brook', '']);
		const many = draw(
			line(30000),
			Array.from({ length: 99 }, (_, i) => hut('Bench ' + String(i), 300 * (i + 1)))
		);
		expect(many.stops.filter((s) => s.name).length).toBeGreaterThanOrEqual(9);
		expect(many.stops.filter((s) => s.name).length).toBeLessThanOrEqual(10);
	});
	it('splits a long walk evenly with no way longer than eight kilometers', () => {
		const points = line(20000),
			result = draw(points);
		expect(result.legs).toHaveLength(3);
		expect(result.legs.every((l) => l.distanceMeters <= 8000)).toBe(true);
		expect(routeCoordinates(result)).toHaveLength(points.length + 2);
		expect(lineMeters(result)).toBeCloseTo(20000, 1);
	});
	it('joins a start, a lone destination and the way back in a loop', () => {
		const points = line(1000);
		const a = ridge(47.6998, 6),
			b = ridge(47.7091, -8);
		const outgoing = draw(points, [], draft(ridge(47.74), a));
		expect(outgoing.stops).toHaveLength(3);
		expect(outgoing.legs.at(-1)?.coordinates[0]).toMatchObject(a);
		const arrival = draw(points, [], draft(b));
		expect(arrival.stops).toHaveLength(2);
		expect(arrival.legs[0]?.coordinates.at(-1)).toMatchObject(b);
		const loop = draw(points, [], draft(b, ridge(47.705, 1000), a));
		expect(loop.returnsToStart).toBe(true);
		expect(loop.stops).toHaveLength(3);
		expect(loop.legs.at(-1)?.coordinates.at(-1)).toMatchObject(b);
		expect(draw(points, [], loop).legs.at(-1)?.drawing).toBe('path');
	});
	it('adds only the missing loop cuts on a closed walk', () => {
		const points = [ridge(47.7), ridge(47.71, 400), ridge(47.71, -400), ridge(47.7)];
		const loop = draw(points);
		expect(loop.stops).toHaveLength(3);
		expect(loop.returnsToStart).toBe(true);
		expect(lineMeters(loop)).toBeCloseTo(pathLengthMeters(points), 0);
		expect(draw(points, [hut('Lookout', 900)]).stops.map((s) => s.name)).toEqual([
			'',
			'Lookout',
			''
		]);
		expect(draw(points, [hut('Lookout', 2100)]).stops.map((s) => s.name)).toEqual([
			'',
			'',
			'Lookout'
		]);
	});
	it('reads both sides of a region boundary and asks about places on the ridge only', async () => {
		const west = (2195 * 360) / 4096 - 180 - 0.0004;
		expect(
			strokeCorridor(
				stroke(
					[
						{ latitude: 47.721, longitude: west },
						{ latitude: 47.729, longitude: west }
					],
					100
				)
			).centers
		).toHaveLength(2);
		const asked: (readonly Coordinate[])[] = [];
		const finger = stroke([ridge(47.718, 12), ridge(47.726, -10)]);
		const result = await traceStroke(
			finger,
			{
				index: () => Promise.resolve({ index: ground(), partial: false }),
				pause: () => Promise.resolve(),
				places: (line) => {
					asked.push(line);
					return Promise.resolve({ rows: [hut('Saddle Hut', 445)], partial: false });
				}
			},
			new AbortController().signal
		);
		expect(asked).toHaveLength(1);
		expect(asked[0]?.every((p) => Math.abs(p.longitude - 12.8317) < 0.00001)).toBe(true);
		expect(placeTrace(EMPTY_DRAFT, finger, result, () => 'id').stops.map((p) => p.name)).toEqual([
			'',
			'Saddle Hut',
			''
		]);
	});
	it('marks uncovered ground past the region limit as unavailable even when every read succeeded', async () => {
		const finger = stroke(Array.from({ length: 26 }, (_, i) => ridge(47 + i / 10)));
		let read = 0;
		const result = await traceStroke(
			finger,
			{
				index: (centers) => {
					read = centers.length;
					return Promise.resolve({ index: ground(), partial: false });
				},
				pause: () => undefined,
				places: () => Promise.resolve({ rows: [], partial: false })
			},
			new AbortController().signal
		);
		expect(read).toBe(24);
		expect(result.incomplete).toBe(true);
		expect(placeTrace(EMPTY_DRAFT, finger, result, () => 'id').legs.at(-1)?.drawing).toBe(
			'unavailable'
		);
	});
	it('retains the drawing on a graph failure and skips places on empty ground', async () => {
		const points = stroke([ridge(47.718, 2000), ridge(47.726, 2000)]);
		let calls = 0;
		const sources = {
			pause: () => undefined,
			places: () => {
				calls++;
				return Promise.reject(new Error());
			}
		};
		for (const index of [
			() => Promise.resolve(null),
			() => Promise.reject(new Error()),
			() => Promise.resolve({ index: ground(), partial: false })
		]) {
			const result = await traceStroke(points, { ...sources, index }, new AbortController().signal);
			expect(result.pieces).toEqual([{ matched: false, coordinates: points.coordinates }]);
		}
		expect(calls).toBe(0);
	});
	it.each(['acrossTheHill', 'alongTheValley'] as const)(
		'retains the alternative from the golden square at %s even on reload',
		async (name) => {
			const router = goldenRouter(),
				ends = ROUTER_LEGS[name];
			const route = await router.route(ends);
			const alternative = route?.alternatives[0];
			if (!alternative) throw new Error('Missing ground');
			const signal = new AbortController().signal;
			const finger = { reach: 25, coordinates: alternative.coordinates };
			const trace = await traceStroke(
				finger,
				{
					pause: () => undefined,
					index: (line, s) => router.strokeIndex(line, s),
					places: () => Promise.reject(new Error())
				},
				signal
			);
			const result = placeTrace(EMPTY_DRAFT, finger, trace, () => 'id');
			expect(result.legs[0]?.drawing).toBe('path');
			expect(Math.abs(lineMeters(result) - alternative.distanceMeters)).toBeLessThan(30);
			expect(Math.abs(lineMeters(result) - route.distanceMeters)).toBeGreaterThan(40);
			const link = drawingFragment(result);
			let id = 0;
			const read = readDrawing(link, () => String(id++));
			if (!read.ok) throw new Error('Invalid link');
			expect(drawingFragment(read.draft)).toBe(link);
			expect(Math.abs(lineMeters(read.draft) - lineMeters(result))).toBeLessThan(3);
			expect(routeCoordinates(read.draft)).toHaveLength(routeCoordinates(result).length);
		}
	);
});
