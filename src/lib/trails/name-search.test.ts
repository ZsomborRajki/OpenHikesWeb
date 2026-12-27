import { describe, it, expect } from 'vitest';
import { classifyName, classifyStop, matchHikes } from './name-search.ts';
import { placeMap } from './trail-map.ts';

describe('the search field', () => {
	it('reads decimal pairs and degrees, minutes and seconds for a stop without searching by name', () => {
		const dms = '47° 30′ 00″ S, 12° 15′ 00″ W';
		for (let i = 0; i < dms.length; i++)
			expect(classifyStop(dms.slice(0, i))).not.toHaveProperty('q');
		expect(classifyStop(dms)).toEqual({ point: { latitude: -47.5, longitude: -12.25 } });
		expect(classifyStop('47.50, -12.25')).toEqual({ point: { latitude: 47.5, longitude: -12.25 } });
		expect(classifyStop(dms.replace('30', '60'))).toBe('outside');
		for (const text of ['E4', '47.63, unknown', 'lat 47.6 long 12', '47.5,12.0 near hut'])
			expect(classifyStop(text)).not.toHaveProperty('q');
		expect(classifyStop('Richterhütte')).toEqual({ q: 'Richterhütte' });
	});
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
		expect(matchHikes(hikes, 'hick')).toEqual([]);
	});
	it('finds a Japanese peak inside a note without spaces', () => {
		const hike = { id: 'a', name: '秋', notes: '名古屋から御在所岳を目指す', places: [] };
		expect(matchHikes([hike], '御在所岳')).toEqual([hike]);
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
	it.each([
		'47° 37′ 48″ N, 12° 57′ 00″ E',
		'47.63 N, 12.95 E',
		'N47.63 E12.95',
		'W −12.95, S +47.63',
		'47°37′48″S 12°57′00″W',
		'N +47.63, E 12.95',
		'E12.95 N47.63',
		'−47.63s 12.95w'
	])('keeps every numeric prefix of %s local', (pair) => {
		for (let i = 1; i <= pair.length; i++)
			expect(classifyName(pair.slice(0, i))).not.toHaveProperty('q');
	});
	it.each([
		'geo:47.63,12.95?z=12',
		'https://maps.google.com/?q=47.63,12.95',
		'openstreetmap.org/#map=14/47.63/12.95'
	])('keeps %s local', (value) => {
		expect(classifyName(value)).toBe('incomplete');
	});
	it('keeps names searchable and asks before sending an ambiguous trail number', () => {
		expect(classifyName('GR 20')).toEqual({ q: 'GR 20' });
		expect(classifyName('North Ridge 47')).toEqual({ q: 'North Ridge 47' });
		expect(classifyName('E4')).toEqual({ explicit: 'E4' });
	});
	it('offers a title confirmation only for bare digits in the published reader', () => {
		for (const numeric of ['2', '2026', '０２', '4'.repeat(96)]) {
			expect(classifyName(' ' + numeric + ' ', true)).toEqual({ numeric });
			expect(classifyName(numeric)).toBe('incomplete');
			expect(classifyStop(numeric)).toBe('incomplete');
		}
		expect(classifyName('4'.repeat(97), true)).toBe('long');
		for (const pair of ['47.63, 12.95', '-47.6, +12', '47° 30′ 00″ N, 12° 15′ 00″ E']) {
			for (let i = 1; i <= pair.length; i++) {
				const prefix = pair.slice(0, i);
				const query = classifyName(prefix, true);
				expect(query).not.toHaveProperty('q');
				if (!/^\d+$/.test(prefix.trim())) expect(query).not.toHaveProperty('numeric');
			}
		}
	});
	it('checks the folded length and word budget before asking', () => {
		expect(classifyName(' ß ')).toEqual({ q: 'ß' });
		expect(classifyName('山')).toBe('short');
		expect(classifyName('東京')).toEqual({ q: '東京' });
		expect(classifyName('a'.repeat(97))).toBe('long');
		expect(classifyName('a '.repeat(9))).toBe('long');
	});
	it('keeps a camera for the same preview and recenters a new search at identical coordinates', () => {
		const place = { name: 'Lake', latitude: 85.051, longitude: 180 };
		const result = placeMap(place);
		expect(result.view).toBe(place);
		expect(placeMap(place).view).toBe(result.view);
		expect(placeMap({ ...place }).view).not.toBe(result.view);
		expect(result.frame?.north).toBeCloseTo(85.051);
		expect(result.markers).toMatchObject([{ coordinate: place, label: 'Lake' }]);
	});
});
