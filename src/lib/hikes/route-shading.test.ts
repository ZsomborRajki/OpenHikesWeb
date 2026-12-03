import { describe, expect, it } from 'vitest';
import { aHike, TRAIL_TEXT } from './hike.fixtures.ts';
import { shadedRuns } from './route-shading.ts';
import { routeLengthMeters } from './route-statistics.ts';

describe('route shading', () => {
	it('colors the golden walk by how steep it is, end to end, with nothing at the pause', () => {
		const { route } = aHike();

		const runs = shadedRuns(route, 'elevation');

		expect(runs.map((run) => run.shade)).toEqual([
			'easiest',
			'easy',
			'easiest',
			'easy',
			'easiest',
			'easy',
			'easiest'
		]);
		expect(runs.at(0)?.startMeters).toBe(0);
		expect(runs.at(-1)?.endMeters).toBeCloseTo(routeLengthMeters(route), 6);
		// The pause ends one stretch on the last point before it, and starts the next on the first after.
		expect(runs[2]?.coordinates.at(-1)).toBe(route[24]);
		expect(runs[3]?.coordinates.at(0)).toBe(route[25]);
	});

	it('colors the golden trail’s climb to the hut', () => {
		expect(shadedRuns(aHike({}, TRAIL_TEXT).route, 'elevation').map((run) => run.shade)).toEqual([
			'hard',
			'moderate'
		]);
	});

	it('colors nothing by nothing', () => {
		expect(shadedRuns(aHike().route, 'off')).toEqual([]);
	});

	it('lays the stretches of a hike across the antimeridian on the line the map draws', () => {
		const route = Array.from({ length: 30 }, (_, index) => ({
			latitude: -16.8,
			longitude: ((179.99 + index * 0.001 + 180) % 360) - 180,
			elevation: 100 + index * 2
		}));

		const longitudes = shadedRuns(route, 'elevation').flatMap((run) =>
			run.coordinates.map((point) => point.longitude)
		);

		expect(longitudes.every((longitude) => longitude > 179)).toBe(true);
	});
});
