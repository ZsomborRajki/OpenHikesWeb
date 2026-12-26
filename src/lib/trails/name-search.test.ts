import { describe, it, expect } from 'vitest';
import { classifyName, matchHikes } from './name-search.ts';
import { placeMap } from './trail-map.ts';

describe('the search field', () => {
	it('matches each term in any of the local name, notes and places, offline', () => {
		const hike = {
			id: 'a',
			name: 'Großglockner',
			notes: 'Thick fog',
			places: ['Kühroint', 'Łódź']
		};
		const hikes = [hike, { ...hike, id: 'b', places: [] }];
		expect(matchHikes(hikes, 'gross FOG łod')).toEqual([hike]);
		expect(matchHikes(hikes, 'kuhr')).toEqual([hike]);
		expect(matchHikes(hikes, 'thic')).toEqual(hikes);
		expect(matchHikes(hikes, ' ')).toEqual([]);
	});
	it('never asks for any prefix of coordinates', () => {
		const pair = ' -47.63, +12.95 ';
		for (let i = 0; i <= pair.length; i++)
			expect(classifyName(pair.slice(0, i))).not.toHaveProperty('q');
		expect(classifyName(pair)).toEqual({ point: { latitude: -47.63, longitude: 12.95 } });
		expect(classifyName('+.3, -180')).toEqual({ point: { latitude: 0.3, longitude: -180 } });
		expect(classifyName('90, 0')).toBe('outside');
		expect(classifyName('0, -180.1')).toBe('outside');
		expect(classifyName('0, 0, 0')).toBe('incomplete');
	});
	it('checks the folded length and word budget before asking', () => {
		expect(classifyName(' ß ')).toEqual({ q: 'ß' });
		expect(classifyName('山')).toBe('short');
		expect(classifyName('東京')).toEqual({ q: '東京' });
		expect(classifyName('a'.repeat(97))).toBe('long');
		expect(classifyName('a '.repeat(9))).toBe('long');
	});
	it('previews the named pin without replacing the prior camera', () => {
		const place = { name: 'Lake', latitude: 85.051, longitude: 180 };
		const result = placeMap(place);
		expect(result.preview?.north).toBeCloseTo(85.051);
		expect(result.markers).toMatchObject([{ coordinate: place, label: 'Lake' }]);
	});
});
