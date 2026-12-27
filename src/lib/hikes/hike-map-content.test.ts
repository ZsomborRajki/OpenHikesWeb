import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { aHike, TRAIL_TEXT } from './hike.fixtures.ts';
import { hikeMapContent } from './hike-map-content.ts';
import { shadedRuns } from './route-shading.ts';

describe('hike map content', () => {
	it('draws the line in the hiker’s color, cut where they paused', () => {
		const { lines } = hikeMapContent(en, aHike(), []);

		expect(lines).toHaveLength(1);
		expect(lines[0]?.color).toBe('#1B7F3B');
		expect(lines[0]?.pieces.map((piece) => piece.length)).toEqual([25, 24]);
	});

	it('draws a line and pins that nothing can press or move', () => {
		const content = hikeMapContent(en, aHike(), []);

		expect(content.lines.map((line) => [line.role, line.pattern, line.pressable])).toEqual([
			['route', 'solid', false]
		]);
		expect(content.markers.some((marker) => marker.draggable)).toBe(false);
		expect(content.interaction).toEqual({
			onMapPress: null,
			onLinePress: null,
			onMarkerTake: null,
			onMarkerMove: null,
			onMarkerStep: null
		});
	});

	it('draws the line alone in its color when it is shaded by nothing', () => {
		expect(hikeMapContent(en, aHike(), []).lines[0]?.stretches).toEqual([]);
	});

	it('draws the stretches it is shaded in over the line', () => {
		const hike = aHike();
		const runs = shadedRuns(hike.route, 'elevation', null);

		const [line] = hikeMapContent(en, hike, runs).lines;

		expect(line?.stretches).toBe(runs);
		expect(line?.stretches.at(0)?.coordinates.at(0)).toEqual(line?.pieces.at(0)?.at(0));
	});

	it('marks a loop’s start and finish with one pin', () => {
		const starts = hikeMapContent(en, aHike(), []).markers.filter(
			(marker) => marker.role !== 'place'
		);

		expect(starts).toEqual([
			{
				id: 'start',
				coordinate: { latitude: 47.7165, longitude: 12.8661 },
				role: 'start',
				label: 'Start and finish',
				symbol: null,
				glyph: null,
				draggable: false
			}
		]);
	});

	it('marks a start and a finish apart with a pin each', () => {
		const { markers } = hikeMapContent(en, aHike({}, TRAIL_TEXT), []);

		expect(markers.map((marker) => [marker.role, marker.label])).toEqual([
			['start', 'Start'],
			['finish', 'Finish'],
			['place', 'Kühroint']
		]);
	});

	it('pins each place with its kind', () => {
		const places = hikeMapContent(en, aHike(), []).markers.filter(
			(marker) => marker.role === 'place'
		);

		expect(places.map((place) => [place.label, place.symbol])).toEqual([
			['Bench', 'viewpoint'],
			['Parking by the Lake', 'parking']
		]);
	});

	it('frames the line and every place', () => {
		const hike = aHike({
			places: [{ latitude: 48, longitude: 13, name: 'Far away', kind: 'summit', note: null }]
		});

		expect(hikeMapContent(en, hike, []).frame).toMatchObject({ north: 48, east: 13 });
	});

	it('draws and frames a hike across the antimeridian the short way, its places beside it', () => {
		// Taveuni, Fiji, where the 180th meridian runs over the island.
		const hike = aHike({
			route: [
				{ latitude: -16.8, longitude: 179.99 },
				{ latitude: -16.8, longitude: -179.99 },
				{ latitude: -16.81, longitude: -179.98 }
			],
			places: [
				{ latitude: -16.8, longitude: -179.995, name: 'Meridian', kind: 'viewpoint', note: null }
			]
		});

		const content = hikeMapContent(en, hike, []);

		expect(content.lines[0]?.pieces[0]?.map((point) => point.longitude)).toEqual([
			179.99, 180.01, 180.02
		]);
		expect(content.frame?.west).toBe(179.99);
		expect(content.frame?.east).toBeCloseTo(180.02, 9);
		expect(content.markers.map((marker) => marker.coordinate.longitude)).toEqual([
			179.99,
			expect.closeTo(180.02, 9),
			expect.closeTo(180.005, 9)
		]);
	});

	it('has no end pins for a line with no points', () => {
		expect(hikeMapContent(en, aHike({ route: [], places: [] }), []).markers).toEqual([]);
	});
});
