import { describe, expect, it } from 'vitest';
import { distanceMeters } from '#lib/general/geodesy.ts';
import { EMPTY_MAP_CONTENT } from './map-content.ts';
import { locationBounds, mapScale, trailBounds } from './map-controls.ts';
import type { MapLine, MapMarker } from './map-surface.ts';

describe('map controls', () => {
	it('measures a round length at the scale of the map', () => {
		expect(mapScale(1, 'us').meters).toBeCloseTo(60.96);
		expect(mapScale(1, 'uk').meters).toBeCloseTo(91.44);
		expect(mapScale(10, 'us').meters).toBeCloseTo(804.672);
		expect(mapScale(40, 'uk').meters).toBeCloseTo(3218.688);
		expect(mapScale(1)).toEqual({ meters: 100, pixels: 100 });
		expect(mapScale(4)).toEqual({ meters: 200, pixels: 50 });
		expect(mapScale(0.08)).toEqual({ meters: 5, pixels: 62.5 });
	});

	it('frames the accuracy circle even across the antimeridian', () => {
		const fix = { latitude: 60, longitude: 179.999, accuracy: 2000 };
		const bounds = locationBounds(fix);
		if (!bounds) throw new Error('Expected bounds for a fix on the map.');
		expect(bounds.east).toBeGreaterThan(180);
		expect(distanceMeters(fix, { ...fix, longitude: bounds.west })).toBeCloseTo(2000, 2);
		expect(distanceMeters(fix, { ...fix, latitude: bounds.north })).toBeCloseTo(2000, 2);
	});

	it('refuses fixes beyond the map and clips an accuracy circle at its edge', () => {
		for (const latitude of [85.1, -89.999, 90])
			expect(locationBounds({ latitude, longitude: 10, accuracy: 75 })).toBeNull();
		expect(locationBounds({ latitude: 85.05, longitude: 10, accuracy: 2000 })?.north).toBeCloseTo(
			85.05113,
			5
		);
	});
	it('frames the current route and stops without the old frame, alternatives or pull spot', () => {
		const near = { latitude: 1, longitude: 2 };
		const far = { latitude: 7, longitude: 8 };
		const line: MapLine = {
			id: 'leg',
			role: 'route',
			pieces: [[near, { latitude: 2, longitude: 3 }]],
			color: null,
			pattern: 'solid',
			stretches: [],
			pressable: false
		};
		const marker: MapMarker = {
			id: 'stop',
			coordinate: { latitude: 3, longitude: 4 },
			role: 'stop',
			glyph: null,
			label: 'Stop',
			symbol: null,
			draggable: true
		};
		expect(
			trailBounds({
				...EMPTY_MAP_CONTENT,
				frame: { south: 0, west: 0, north: 10, east: 10 },
				lines: [line, { ...line, role: 'alternative', pieces: [[near, far]] }],
				markers: [
					marker,
					{ ...marker, role: 'via', coordinate: far },
					{
						...marker,
						role: 'place',
						coordinate: far,
						action: { icon: 'hut', open: () => undefined }
					}
				]
			})
		).toEqual({ south: 1, west: 2, north: 3, east: 4 });
		expect(trailBounds(EMPTY_MAP_CONTENT)).toBeNull();
	});
});
