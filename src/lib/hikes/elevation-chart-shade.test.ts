//
// The elevation chart in the map line's colors: the iOS app's
// ElevationChartShadeTests for the bands its gradient is built from. The
// bands are where a wrong answer would draw: a gap nobody measured, or two
// stretches that overlap, would put a color where the map has none, or hand
// the gradient stops that run backwards.
//

import { describe, expect, it } from 'vitest';
import { chartBands } from './elevation-chart-shade.ts';

describe('elevation chart shade', () => {
	it('draws stretches that meet end to end as bands that meet, each its share of the width', () => {
		const bands = chartBands(
			[
				{ startMeters: 0, endMeters: 250, shade: 'easiest' },
				{ startMeters: 250, endMeters: 1000, shade: 'hard' }
			],
			0,
			1000
		);

		expect(bands).toEqual([
			{ start: 0, end: 0.25, shade: 'easiest' },
			{ start: 0.25, end: 1, shade: 'hard' }
		]);
	});

	it('draws a stretch nothing was measured along in the chart’s own color', () => {
		const bands = chartBands(
			[
				{ startMeters: 100, endMeters: 400, shade: 'easy' },
				{ startMeters: 600, endMeters: 800, shade: 'harder' }
			],
			0,
			1000
		);

		expect(bands).toEqual([
			{ start: 0, end: 0.1, shade: null },
			{ start: 0.1, end: 0.4, shade: 'easy' },
			{ start: 0.4, end: 0.6, shade: null },
			{ start: 0.6, end: 0.8, shade: 'harder' },
			{ start: 0.8, end: 1, shade: null }
		]);
	});

	it('never lets stretches overlap, or run past the chart', () => {
		const bands = chartBands(
			[
				{ startMeters: 0, endMeters: 600, shade: 'easy' },
				{ startMeters: 400, endMeters: 900, shade: 'hard' },
				{ startMeters: 900, endMeters: 1500, shade: 'harder' },
				{ startMeters: 1500, endMeters: 1800, shade: 'hardest' }
			],
			0,
			1000
		);

		expect(bands).toEqual([
			{ start: 0, end: 0.6, shade: 'easy' },
			{ start: 0.6, end: 0.9, shade: 'hard' },
			{ start: 0.9, end: 1, shade: 'harder' }
		]);
	});

	it('has no bands with nothing to color, and the chart keeps its own color', () => {
		const shade = { startMeters: 0, endMeters: 100, shade: 'easy' } as const;

		expect(chartBands([], 0, 1000)).toEqual([]);
		expect(chartBands([shade], 0, 0)).toEqual([]);
		expect(chartBands([{ ...shade, startMeters: 2000, endMeters: 2100 }], 0, 1000)).toEqual([]);
	});

	it('measures the bands from where the chart starts along the route', () => {
		const bands = chartBands([{ startMeters: 300, endMeters: 700, shade: 'moderate' }], 200, 1200);

		expect(bands).toEqual([
			{ start: 0, end: 0.1, shade: null },
			{ start: 0.1, end: 0.5, shade: 'moderate' },
			{ start: 0.5, end: 1, shade: null }
		]);
	});
});
