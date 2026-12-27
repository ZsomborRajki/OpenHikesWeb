import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { Measurements, formatDateTime } from '#lib/general/formatting.ts';
import { aHike } from './hike.fixtures.ts';
import { figureTiles } from './hike-figures.ts';
import { hikeTiming } from './hike-timing.ts';
import type { RoutePoint } from './route.ts';

function point(step: number, seconds?: number, startsSegment = false): RoutePoint {
	return {
		latitude: 0,
		longitude: step / 1000,
		...(seconds === undefined ? {} : { seconds }),
		startsSegment
	};
}

const walk = aHike();
const figures = {
	...walk.figures,
	distanceMeters: null,
	movingSeconds: null,
	durationSeconds: null
};

describe('a hike’s timing', () => {
	it('matches the golden walk through RouteSegments and SustainedSpeedAccumulator at 655b33a', () => {
		const result = hikeTiming(walk);
		expect(result.overall).toBe(5257 / 7800);
		expect(result.moving).toBe(5257 / 7200);
		expect(result.maximum).toBeCloseTo(0.8818726398107807, 8);
		expect(result.start).toBeNull();
		expect(result.end).toBeNull();
		expect(result.segments).toHaveLength(2);
		const [first, last] = result.segments;
		expect(first).toMatchObject({ seconds: 3600, stop: 750, ascent: 184 });
		expect(first?.meters).toBeCloseTo(2696.750784662, 6);
		expect(last).toMatchObject({ seconds: 3450, stop: null });
		expect(last?.meters).toBeCloseTo(2560.249215338, 6);
		expect(last?.ascent).toBeCloseTo(11.8);
	});

	it('labels a maximum inferred from a shared line and keeps a trimmed clock’s real start', () => {
		const format = new Measurements('en-US', 'metric', 'celsius');
		const captions = (origin: number | null) =>
			figureTiles(walk, format, en, hikeTiming(walk, origin)).map((tile) => tile.caption);
		expect(captions(null)).toContain('Estimated Max Speed');
		expect(captions(0)).toContain('Max Speed');
		const timing = hikeTiming({ route: [point(0, 3600), point(1, 5400)], figures }, 0);
		expect(timing.start).toEqual(new Date(3600000));
		expect(timing.end).toEqual(new Date(5400000));
	});

	it('uses the first and last stamps and only a real GPX origin for dates', () => {
		const startsAt = Date.UTC(2026, 1, 1, 23);
		const hike = { route: [point(0), point(1, 0), point(2, 7200), point(3)], figures };
		const result = hikeTiming(hike, startsAt);
		const format = new Measurements('en-US', 'us', 'fahrenheit');
		expect(figureTiles(hike, format, en, result).slice(-2)).toEqual([
			{ caption: 'Start', value: formatDateTime(new Date(startsAt), format.locale) },
			{ caption: 'End', value: formatDateTime(new Date(startsAt + 7200000), format.locale) }
		]);
		expect(hikeTiming(hike, NaN).start).toBeNull();
		expect(hikeTiming({ ...hike, route: [point(0)] }, startsAt).end).toBeNull();
	});

	it('averages a partial clock over just its ground, including gaps between stamps', () => {
		const result = hikeTiming({
			route: [
				point(0),
				point(8, 0),
				point(9),
				point(10, 120),
				point(11),
				point(50, 300, true),
				point(51, 360)
			],
			figures: { ...figures, distanceMeters: 1200, durationSeconds: 360, movingSeconds: 180 }
		});
		// The whole clock includes step 11. The first run's own clock ends at 10.
		expect(result.overall).toBeCloseTo(400 / 360);
		expect(result.moving).toBeCloseTo(400 / 180);
		const first = result.segments[0];
		expect(first?.meters).toBeCloseTo(1100);
		expect(first?.speed).toBeCloseTo(200 / 120);
		expect(first?.ascent).toBeNull();
		expect(first?.stop).toBe(180);
	});

	it('keeps a single stop across lone fixes and omits times where clocks are missing or reverse', () => {
		const result = hikeTiming({
			route: [
				point(0, 0),
				point(3, 300),
				point(20, 900, true),
				point(40, 1500, true),
				point(43, 1300),
				point(80, undefined, true),
				point(81)
			],
			figures
		});
		expect(result.segments).toHaveLength(3);
		expect(result.segments[0]).toMatchObject({ seconds: 300, stop: 1200 });
		expect(result.segments[1]).toMatchObject({ seconds: null, speed: null, stop: null });
		expect(result.segments[2]).toMatchObject({ seconds: null, speed: null, stop: null });
	});

	it('uses duration and moving time independently when a link carries totals alone', () => {
		const route = [point(0), point(1), point(3, undefined, true), point(4)];
		expect(hikeTiming({ route, figures })).toMatchObject({
			start: null,
			end: null,
			maximum: null,
			moving: null,
			overall: null,
			segments: []
		});
		expect(
			hikeTiming({ route, figures: { ...figures, durationSeconds: 0, movingSeconds: 200 } }).moving
		).toBeCloseTo(222.39 / 200);
		expect(hikeTiming({ route, figures: { ...figures, durationSeconds: 0 } }).overall).toBeNull();
		expect(hikeTiming({ route: walk.route, figures })).toMatchObject({
			overall: null,
			moving: null
		});
	});

	it('keeps no list for one walked run, even beside a lone fix', () => {
		expect(
			hikeTiming({ route: [point(0, 0), point(1, 1, true), point(2, 2)], figures }).segments
		).toEqual([]);
	});

	it('scales no distance onto a stationary run', () => {
		const route = [point(1, 0), point(1, 10), point(2, 15, true), point(2, 30)];
		expect(hikeTiming({ route, figures }).segments[0]).toMatchObject({ meters: 0, speed: 0 });
	});

	it('caps the list at thirty and still reads the last stamp of a heavily split GPX', () => {
		const route = Array.from({ length: 150000 }, (_, i) => point(i, i, i % 2 === 0));
		expect(hikeTiming({ route: route.slice(0, 60), figures }).segments).toHaveLength(30);
		expect(hikeTiming({ route: route.slice(0, 62), figures }).segments).toHaveLength(0);
		expect(hikeTiming({ route, figures }, 0)).toMatchObject({
			segments: [],
			end: new Date(149999000)
		});
	});
});
