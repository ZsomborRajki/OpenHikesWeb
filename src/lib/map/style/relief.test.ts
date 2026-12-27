import { describe, expect, it } from 'vitest';
import { surface } from '../relief/relief.fixtures.ts';
import { contourStyle, reliefPixels } from './relief.ts';

function center(grid: ReturnType<typeof surface>, dark = false) {
	const at = (((grid.width + 1) * grid.width) / 2) * 4;
	return [...reliefPixels(grid, dark).slice(at, at + 4)];
}
describe('terrain light and contour ink', () => {
	it('keeps flat ground clear and leaves the boundary and unknown slopes transparent', () => {
		expect(center(surface(() => 200))).toEqual([0, 0, 0, 0]);
		expect(center(surface((x) => (x === 16 ? NaN : x)))).toEqual([0, 0, 0, 0]);
		expect(center(surface((x) => (x === 15 ? NaN : x)))).toEqual([0, 0, 0, 0]);
		expect(
			reliefPixels(
				surface((x) => x),
				true
			)[3]
		).toBe(0);
	});
	it('lights the northwest face warmly and the opposite one in cool shade in each palette', () => {
		const sunny = surface((x, y) => 4 * (x + y));
		const away = surface((x, y) => -4 * (x + y));
		expect(center(sunny).slice(0, 3)).toEqual([255, 252, 237]);
		expect(center(sunny, true).slice(0, 3)).toEqual([255, 245, 214]);
		expect(center(away).slice(0, 3)).toEqual([41, 46, 54]);
		expect(center(away, true).slice(0, 3)).toEqual([5, 8, 10]);
		expect(Number(center(sunny, true)[3])).toBeLessThan(Number(center(sunny)[3]));
		expect(Number(center(away)[3])).toBeGreaterThan(70);
	});
	it('uses the broad slope where known and exaggerates distant ground more', () => {
		const hill = surface((x) => x, 11);
		const alone = center(hill);
		expect(Number(alone[3])).toBeGreaterThan(Number(center(surface((x) => x, 19))[3]));
		hill.broad.fill(0);
		expect(Number(center(hill)[3])).toBeLessThan(Number(alone[3]));
		hill.broad.fill(NaN);
		expect(center(hill)).toEqual(alone);
	});
	it('matches the app’s light and dark contour lines, index strokes and figures', () => {
		expect(contourStyle(14, false)).toEqual({
			line: '#8C6A4A',
			plain: { width: 0.4, alpha: 0.32 },
			index: { width: 0.7, alpha: 0.46 },
			size: 8,
			ink: '#735237',
			halo: '#FFFFFF',
			haloWidth: 1.2
		});
		expect(contourStyle(17, true)).toEqual({
			line: '#B89B7C',
			plain: { width: 0.6, alpha: 0.24 },
			index: { width: 1, alpha: 0.4 },
			size: 9,
			ink: '#D9BE9E',
			halo: '#0F1113',
			haloWidth: 1.2
		});
	});
});
