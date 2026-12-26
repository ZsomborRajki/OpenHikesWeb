import { describe, expect, it } from 'vitest';
import type { TrailAnalysis } from '#lib/routing/trail-breakdown.ts';
import { goldenGraphReader } from '#lib/routing/trail-graph-square.fixtures.ts';
import { aHike, TRAIL_TEXT, WALK_TEXT } from './hike.fixtures.ts';
import { measureTrail } from './hike-trail.ts';

const WALK = aHike({}, WALK_TEXT).route;
const TRAIL = aHike({}, TRAIL_TEXT).route;

/** An analysis to the centimeter and the hundredth of a percent: what a screen could show of it. */
function rounded(analysis: TrailAnalysis | null) {
	const shares = (breakdown: TrailAnalysis['surface'] | TrailAnalysis['difficulty']) =>
		breakdown?.shares.map(({ category, meters, fraction }) => [
			category,
			Math.round(meters * 100) / 100,
			Math.round(fraction * 10_000) / 10_000
		]);
	return {
		surface: shares(analysis?.surface ?? null),
		difficulty: shares(analysis?.difficulty ?? null),
		surveyed: [analysis?.surface, analysis?.difficulty].map(
			(breakdown) => Math.round((breakdown?.surveyedFraction ?? 0) * 10_000) / 10_000
		),
		runs: analysis?.difficultyRuns.map(({ category, coordinates, meters }) => [
			category,
			coordinates.length,
			Math.round(meters.start * 100) / 100,
			Math.round(meters.end * 100) / 100
		])
	};
}

describe('the trail under a shared hike', () => {
	// Pinned from the golden squares, and the same to a ten-millionth of a
	// meter as an independent reading of the whole squares the server served.
	it('measures the golden walk over the golden squares', async () => {
		const trail = await measureTrail(WALK, goldenGraphReader());

		expect(trail?.surface?.totalMeters).toBeCloseTo(5257.43, 2);
		expect(rounded(trail)).toEqual({
			surface: [
				['gravel', 897.95, 0.1708],
				['paved', 498.41, 0.0948],
				['ground', 364.95, 0.0694],
				['unmapped', 3286.58, 0.6251],
				['unknown', 209.54, 0.0399]
			],
			difficulty: [
				['mountain_hiking', 322.88, 0.0614],
				['hiking', 39.09, 0.0074],
				['unmapped', 3286.58, 0.6251],
				['unknown', 1608.87, 0.306]
			],
			surveyed: [0.335, 0.0689],
			runs: [
				['mountain_hiking', 2, 0, 58.84],
				['mountain_hiking', 2, 137.3, 175.33],
				['hiking', 2, 2599.24, 2638.33],
				['mountain_hiking', 2, 4878.88, 4951.04],
				['mountain_hiking', 3, 5025.12, 5159.36],
				['mountain_hiking', 2, 5237.81, 5257.43]
			]
		});
	});

	it('measures the golden trail over the golden squares', async () => {
		const trail = await measureTrail(TRAIL, goldenGraphReader());

		expect(trail?.surface?.totalMeters).toBeCloseTo(3206.04, 2);
		expect(rounded(trail)).toEqual({
			surface: [
				['gravel', 685.66, 0.2139],
				['ground', 38.88, 0.0121],
				['unmapped', 2481.49, 0.774]
			],
			difficulty: [
				['mountain_hiking', 196.62, 0.0613],
				['hiking', 176.14, 0.0549],
				['unmapped', 2481.49, 0.774],
				['unknown', 351.79, 0.1097]
			],
			surveyed: [0.226, 0.1163],
			runs: [
				['hiking', 2, 19.31, 115.85],
				['hiking', 2, 1291.15, 1370.75],
				['mountain_hiking', 2, 1430.45, 1568.47],
				['mountain_hiking', 2, 1745.92, 1765.64],
				['mountain_hiking', 2, 2390.8, 2429.68]
			]
		});
	});

	it('gives no answer when a square under the hike could not be read', async () => {
		const read = goldenGraphReader({ 'routing/12/2195/1430': 'unavailable' });

		expect(await measureTrail(TRAIL, read)).toBeNull();
	});

	it('gives no answer when one region under the hike could be read and another could not', async () => {
		// The walk's region and the trail's, of which only the walk's is read.
		const both = [...WALK, ...TRAIL];
		const read = goldenGraphReader({ 'routing/12/2195/1430': 'unavailable' });
		expect(await read(both)).toMatchObject({ status: 'loaded', complete: false });

		expect(await measureTrail(both, read)).toBeNull();
	});

	it('gives no answer when the reading is given up on', async () => {
		expect(await measureTrail(WALK, goldenGraphReader(), AbortSignal.abort())).toBeNull();
	});

	it('finds no trail under a hike where the ground has none', async () => {
		const empty = goldenGraphReader({ 'routing/12/2194/1428': new Uint8Array() });

		const trail = await measureTrail(WALK, empty);

		expect(trail).toEqual({ surface: null, difficulty: null, surfaceRuns: [], difficultyRuns: [] });
	});
});
