import { describe, expect, it } from 'vitest';
import { routeFor } from './selection.ts';

describe('Community route selection', () => {
	const position = { latitude: 45, longitude: 10 };
	const place = { ...position, id: 'private', name: 'Tree', note: 'Shade', symbol: 'tree' };
	const item = {
		id: 'private',
		title: 'Hill',
		day: '2026-03-01',
		listing: null,
		notes: 'Private notes',
		data: {
			route: [
				{ ...position, timestamp: 12 },
				{ ...position, elevation: 501, startsSegment: true }
			],
			places: [place, place]
		}
	};
	it('sends only selected route fields, preserving breaks and giving places stable local ordinals', () => {
		const selected = routeFor(item, false);
		expect(selected).toEqual({
			route: [position, { ...position, elevation: 501, boundary: 'paused' }],
			places: [
				{ ...place, id: '00000000-0000-4000-8000-000000000000', note: '' },
				{ ...place, id: '00000000-0000-4000-8000-000000000001', note: '' }
			]
		});
		expect(JSON.stringify(routeFor(item, false))).toEqual(JSON.stringify(selected));
		expect(routeFor(item, true)?.places.map((p) => p.note)).toEqual(['Shade', 'Shade']);
	});
	it('never sends a line or places with a photo contribution', () => {
		expect(routeFor({ ...item, data: null, listing: 'osm:r/42' }, true)).toBeNull();
	});
});
