import { describe, expect, it } from 'vitest';
import { aHike, TRAIL_TEXT } from './hike.fixtures.ts';
import { hikeMapContent } from './hike-map-content.ts';

describe('hike map content', () => {
	it('draws the line in the hiker’s color, cut where they paused', () => {
		const { lines } = hikeMapContent(aHike());

		expect(lines).toHaveLength(1);
		expect(lines[0]?.color).toBe('#1B7F3B');
		expect(lines[0]?.pieces.map((piece) => piece.length)).toEqual([25, 24]);
	});

	it('marks a loop’s start and finish with one pin', () => {
		const starts = hikeMapContent(aHike()).markers.filter((marker) => marker.role !== 'place');

		expect(starts).toEqual([
			{
				id: 'start',
				coordinate: { latitude: 47.7165, longitude: 12.8661 },
				role: 'start',
				label: 'Start and finish',
				symbol: null
			}
		]);
	});

	it('marks a start and a finish apart with a pin each', () => {
		const { markers } = hikeMapContent(aHike({}, TRAIL_TEXT));

		expect(markers.map((marker) => [marker.role, marker.label])).toEqual([
			['start', 'Start'],
			['finish', 'Finish'],
			['place', 'Kühroint']
		]);
	});

	it('pins each place with its kind', () => {
		const places = hikeMapContent(aHike()).markers.filter((marker) => marker.role === 'place');

		expect(places.map((place) => [place.label, place.symbol])).toEqual([
			['Bench', 'viewpoint'],
			['Parking by the Lake', 'parking']
		]);
	});

	it('frames the line and every place', () => {
		const hike = aHike({
			places: [{ latitude: 48, longitude: 13, name: 'Far away', kind: 'summit', note: null }]
		});

		expect(hikeMapContent(hike).frame).toMatchObject({ north: 48, east: 13 });
	});

	it('has no end pins for a line with no points', () => {
		expect(hikeMapContent(aHike({ route: [], places: [] })).markers).toEqual([]);
	});
});
