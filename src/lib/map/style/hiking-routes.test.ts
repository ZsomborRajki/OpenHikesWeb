import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, it, expect } from 'vitest';
import { ROUTES, routeLayers, signLayer } from './hiking-routes.ts';
describe('hiking route strokes', () => {
	it('passes MapLibre validation at all six stroke scales', () => {
		const style = {
			version: 8,
			sources: { [ROUTES]: { type: 'vector', tiles: ['routes://tiles/{z}/{x}/{y}'] } },
			layers: [...routeLayers, signLayer]
		};
		expect(validateStyleMin(style as unknown as Parameters<typeof validateStyleMin>[0])).toEqual(
			[]
		);
		expect(routeLayers.filter((l) => l.type === 'line')).toHaveLength(37);
		expect(routeLayers.some((l) => l.minzoom === 11 && l.paint['line-color'] === '#006666')).toBe(
			true
		);
	});
});
