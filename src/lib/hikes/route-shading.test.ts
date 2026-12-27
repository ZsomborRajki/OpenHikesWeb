import { describe, expect, it } from 'vitest';
import type { TrailAnalysis } from '#lib/routing/trail-breakdown.ts';
import { DIFFICULTIES, isSurveyed } from '#lib/routing/trail-categories.ts';
import { goldenGraphReader } from '#lib/routing/trail-graph-square.fixtures.ts';
import { aHike, TRAIL_TEXT } from './hike.fixtures.ts';
import { measureTrail } from './hike-trail.ts';
import { coloringOutcome, gradeShade, shadedRuns } from './route-shading.ts';
import { routeLengthMeters } from './route-statistics.ts';

/** A line along the equator from 179.99° east across the antimeridian, a point every 0.001°. */
function acrossTheAntimeridian(length: number) {
	return Array.from({ length }, (_, index) => ({
		latitude: -16.8,
		longitude: ((179.99 + index * 0.001 + 180) % 360) - 180,
		elevation: 100 + index * 2
	}));
}

describe('route shading', () => {
	it('colors the golden walk by how steep it is, end to end, with nothing at the pause', () => {
		const { route } = aHike();

		const runs = shadedRuns(route, 'elevation', null);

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
		const { route } = aHike({}, TRAIL_TEXT);

		expect(shadedRuns(route, 'elevation', null).map((run) => run.shade)).toEqual([
			'hard',
			'moderate'
		]);
	});

	it('colors nothing by nothing', async () => {
		const { route } = aHike();

		expect(shadedRuns(route, 'off', await measureTrail(route, goldenGraphReader()))).toEqual([]);
	});

	it('colors the golden walk by the grades of the trails under it, and nothing else', async () => {
		const { route } = aHike();
		const trail = await measureTrail(route, goldenGraphReader());

		const runs = shadedRuns(route, 'difficulty', trail);

		expect(runs.map((run) => run.shade)).toEqual([
			'easy',
			'easy',
			'easiest',
			'easy',
			'easy',
			'easy'
		]);
		expect(runs.map((run) => [run.startMeters, run.endMeters])).toEqual(
			trail?.difficultyRuns.map(({ meters }) => [meters.start, meters.end])
		);
		expect(runs.map((run) => run.coordinates)).toEqual(
			trail?.difficultyRuns.map(({ coordinates }) => coordinates)
		);
	});

	it('colors nothing by difficulty until the trail is measured', () => {
		expect(shadedRuns(aHike().route, 'difficulty', null)).toEqual([]);
	});

	it('draws each SAC grade in its own step of the scale, easiest first, as the app does', () => {
		expect(DIFFICULTIES.filter((grade) => isSurveyed(grade)).map(gradeShade)).toEqual([
			'easiest',
			'easy',
			'moderate',
			'hard',
			'harder',
			'hardest'
		]);
	});

	it('lays the stretches of a hike across the antimeridian on the line the map draws', () => {
		const longitudes = shadedRuns(acrossTheAntimeridian(30), 'elevation', null).flatMap((run) =>
			run.coordinates.map((point) => point.longitude)
		);

		expect(longitudes.every((longitude) => longitude > 179)).toBe(true);
	});

	it('lays the graded stretches of a hike across the antimeridian on the line the map draws', () => {
		const route = acrossTheAntimeridian(30);
		const trail: TrailAnalysis = {
			surface: null,
			difficulty: null,
			surfaceRuns: [],
			difficultyRuns: [
				{
					category: 'alpine_hiking',
					coordinates: route
						.slice(5, 20)
						.map(({ latitude, longitude }) => ({ latitude, longitude })),
					meters: { start: 500, end: 2000 }
				}
			]
		};

		const [run] = shadedRuns(route, 'difficulty', trail);

		expect(run?.shade).toBe('hard');
		expect(run?.coordinates.map(({ longitude }) => Math.round(longitude * 1000) / 1000)).toEqual(
			Array.from({ length: 15 }, (_, index) => Math.round((179.995 + index * 0.001) * 1000) / 1000)
		);
	});

	it('says the line is colored once it is drawn in a coloring’s stretches', () => {
		const runs = shadedRuns(aHike().route, 'elevation', null);

		expect(coloringOutcome('elevation', runs, { status: 'measuring' })).toBe('colored');
	});

	it('says the grades are on their way while the trail is measured', () => {
		expect(coloringOutcome('difficulty', [], { status: 'measuring' })).toBe('finding');
	});

	it('says the line has none of a coloring’s colors when there are none to draw', () => {
		const { route } = aHike({
			route: aHike().route.map(({ latitude, longitude }) => ({ latitude, longitude }))
		});

		expect(
			coloringOutcome('elevation', shadedRuns(route, 'elevation', null), { status: 'measuring' })
		).toBe('uncolored');
		expect(coloringOutcome('difficulty', [], { status: 'unavailable' })).toBe('uncolored');
		expect(coloringOutcome('off', [], { status: 'measuring' })).toBe('uncolored');
	});
});
