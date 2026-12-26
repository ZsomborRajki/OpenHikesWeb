import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, it, expect, vi } from 'vitest';
import { hikeMapContent } from '#lib/hikes/hike-map-content.ts';
import { trailFacts } from './curated-trail-facts.ts';
import { trailMap, sketch } from './trail-map.ts';

const coordinate = { latitude: 0, longitude: 180 };
const route = [
	{ latitude: 0, longitude: 179.99 },
	{ latitude: 0, longitude: -179.99 }
];
const trail = {
	relationId: 42,
	name: 'Across',
	coordinate,
	lengthMeters: 2224,
	route,
	box: { south: 0, north: 0, west: -179.99, east: 179.99 },
	facts: trailFacts(new Map(), route)
};
describe('trail lines', () => {
	it('fits a date line crossing in the row and keeps it continuous on the map', () => {
		expect(sketch(trail)).toBe('5.0,50.0 95.0,50.0');
		expect(sketch({ ...trail, route: [] })).toBe('');
		const open = vi.fn();
		const { lines, interaction } = trailMap([trail, { ...trail, relationId: 43 }], 43, null, open);
		expect(lines.map((line) => line.role)).toEqual(['alternative', 'route']);
		expect(lines[0]?.pieces[0]?.[1]?.longitude).toBeCloseTo(180.01);
		interaction.onLinePress?.(
			{ lineId: '42', coordinate, pieceIndex: 0, segmentIndex: 0 },
			coordinate
		);
		expect(open).toHaveBeenCalledWith(42);
		expect(lines[1]?.emphasized).toBe(true);
		const preview = hikeMapContent(en, { route, places: [], tint: null }, []);
		expect(preview.frame?.east).toBeCloseTo(180.01);
		expect(preview.interaction.onLinePress).toBeNull();
	});
});
