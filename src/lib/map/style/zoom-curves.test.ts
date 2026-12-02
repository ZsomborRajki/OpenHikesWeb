import { describe, expect, it } from 'vitest';
import {
	curveValue,
	mapZoom,
	matchOf,
	rounded,
	stopsOf,
	widthCurve,
	widthsBy
} from './zoom-curves.ts';

const CURVE = stopsOf('12 1 14 4 16 4');

describe('zoom curves', () => {
	it('reads stops written as the app’s tables are', () => {
		expect(stopsOf('5 .5 8 1')).toEqual([
			[5, 0.5],
			[8, 1]
		]);
	});

	it('is nothing below its first stop, and its last value past its last', () => {
		expect(curveValue(CURVE, 11)).toBe(0);
		expect(curveValue(CURVE, 20)).toBe(4);
	});

	it('runs geometrically between stops, as the app’s ZoomCurve does', () => {
		expect(curveValue(CURVE, 13)).toBeCloseTo(2, 9);
		expect(curveValue(CURVE, 12.5)).toBeCloseTo(Math.SQRT2, 9);
	});

	it('is nothing at all without stops', () => {
		expect(curveValue([], 14)).toBe(0);
	});

	it('draws at MapLibre’s zoom what Carto draws one zoom deeper', () => {
		expect(mapZoom(14)).toBe(13);
	});

	it('samples a curve at every Carto zoom from its first', () => {
		const expression = widthCurve(stopsOf('18 1 19 2'));

		expect(expression).toEqual(['interpolate', ['linear'], ['zoom'], 17, 1, 18, 2, 19, 2]);
	});

	it('chooses between curves by a key, and widens only what is drawn', () => {
		const expression = widthsBy(
			['get', 'kind'],
			{ wide: stopsOf('19 4'), late: stopsOf('20 1') },
			0.5
		);

		expect(expression).toEqual([
			'interpolate',
			['linear'],
			['zoom'],
			18,
			['match', ['get', 'kind'], 'wide', 4.5, 'late', 0, 0],
			19,
			['match', ['get', 'kind'], 'wide', 4.5, 'late', 1.5, 0]
		]);
	});

	it('writes a table as a match', () => {
		expect(matchOf(['get', 'kind'], { a: 1, b: 2 }, 0)).toEqual([
			'match',
			['get', 'kind'],
			'a',
			1,
			'b',
			2,
			0
		]);
	});

	it('rounds to three decimals', () => {
		expect(rounded(1.23456)).toBe(1.235);
	});
});
