import { describe, expect, it } from 'vitest';
import { contourFigure } from './contour-figure.ts';
import type { Contour } from './contours.ts';
const tile = { zoom: 14, x: 40, y: 20 };
function line(y: number, index = true): Contour {
	return {
		index,
		height: index ? 1000 : 1020,
		closed: false,
		points: [
			{ x: 0, y },
			{ x: 256, y }
		]
	};
}
describe('heights written along contours', () => {
	it('writes only on alternate tiles, from zoom 13 for index lines and zoom 16 for any line', () => {
		const lines = [line(128)];
		expect(contourFigure({ ...tile, zoom: 12 }, lines)).toBeUndefined();
		expect(contourFigure({ ...tile, x: 41 }, lines)).toBeUndefined();
		expect(contourFigure(tile, [])).toBeUndefined();
		expect(contourFigure(tile, [line(128, false)])).toBeUndefined();
		expect(contourFigure({ ...tile, zoom: 16 }, [line(128, false)])?.text).toBe('1020');
	});
	it('favors the index line and aims at a repeatable point inside the tile', () => {
		const close = { ...tile, zoom: 17 };
		const lines = [line(130, false), line(132)];
		const label = contourFigure(close, lines);
		expect(label).toMatchObject({ text: '1000', angle: 0, y: 132 });
		expect(label?.x).toBeGreaterThanOrEqual(64);
		expect(label?.x).toBeLessThan(192);
		expect(contourFigure(close, [...lines].reverse())).toEqual(label);
		expect(contourFigure({ ...close, x: 42 }, lines)?.x).not.toBe(label?.x);
	});
	it('keeps a number upright in either direction and off clipped or too-short segments', () => {
		const reversed = {
			...line(128),
			points: [
				{ x: 240, y: 156 },
				{ x: 240, y: 156 },
				{ x: 20, y: 101 }
			]
		};
		expect(contourFigure(tile, [reversed])?.angle).toBeCloseTo(Math.atan(0.25), 8);
		const short = {
			...line(128),
			points: [
				{ x: 100, y: 100 },
				{ x: 110, y: 100 }
			]
		};
		expect(contourFigure(tile, [short, line(2), line(400)])).toBeUndefined();
	});
});
