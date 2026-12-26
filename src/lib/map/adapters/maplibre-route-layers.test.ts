import { describe, it, expect, vi } from 'vitest';
import { addRouteLayers, drawRouteLines } from './maplibre-route-layers.ts';
describe('MapLibre routes', () => {
	it('uses a circle layer for isolated fixes and never emits a singleton LineString', () => {
		const setData = vi.fn();
		const addLayer = vi.fn();
		const map = {
			addSource: vi.fn(),
			addLayer,
			getStyle: () => ({ layers: [] }),
			getSource: () => ({ setData })
		} as unknown as Parameters<typeof addRouteLayers>[0];
		const token = () => '5px';
		addRouteLayers(map, token);
		expect(addLayer).toHaveBeenCalledWith(
			expect.objectContaining({ type: 'circle', filter: ['==', ['get', 'role'], 'fix'] }),
			undefined
		);
		const a = { latitude: 45, longitude: 12 };
		const b = { latitude: 46, longitude: 13 };
		drawRouteLines(
			map,
			[
				{
					id: 'one',
					role: 'route',
					pattern: 'solid',
					pressable: true,
					color: null,
					stretches: [],
					pieces: [[a], [b]]
				}
			],
			null,
			token
		);
		expect(setData).toHaveBeenCalledWith({
			type: 'FeatureCollection',
			features: [
				expect.objectContaining({
					geometry: {
						type: 'MultiPoint',
						coordinates: [
							[12, 45],
							[13, 46]
						]
					}
				})
			]
		});
	});
});
