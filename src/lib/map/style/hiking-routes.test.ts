import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, it, expect } from 'vitest';
import { ROUTES, routeLayers, signLayer } from './hiking-routes.ts';
describe('hiking route strokes', () => {
	it.each([false, true])(
		'passes MapLibre validation at all six stroke scales (dark %s)',
		(dark) => {
			const layers = routeLayers(dark);
			const style = {
				version: 8,
				sources: { [ROUTES]: { type: 'vector', tiles: ['routes://tiles/{z}/{x}/{y}'] } },
				layers: [...layers, signLayer]
			};
			expect(validateStyleMin(style as unknown as Parameters<typeof validateStyleMin>[0])).toEqual(
				[]
			);
			if (!dark) expect(layers).toHaveLength(37);
			expect(layers.some((l) => l.minzoom === 11 && l.paint['line-color'] === '#006666')).toBe(
				true
			);
		}
	);
	it('edges exposed dark ink and drops the translucent shadows at trail scale', () => {
		const strokes = routeLayers(true).filter((l) => l.minzoom === 13);
		expect(strokes.some((l) => l.paint['line-color'].startsWith('rgba'))).toBe(false);
		const edges = strokes.filter((l) => l.paint['line-color'] === '#D9D6D1');
		expect(edges.map((l) => [l.paint['line-width'], l.filter[2]])).toEqual([
			[4.5, ['literal', [1]]],
			[8, ['literal', [4, 5, 6, 7]]],
			[11, ['literal', [8, 9, 10, 11, 12, 13, 14, 15]]]
		]);
	});
});
