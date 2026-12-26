import { describe, it, expect } from 'vitest';
import { listFragment, readList } from './list-link.ts';

const area = {
	center: { latitude: 49.213478, longitude: 368.41923 },
	zoom: 11.6234,
	bounds: { north: 49.3, south: 49.2, west: 368.3, east: 368.5 }
};
const search = '#search=49,8,49.5,9,49.25,8.5&sort=name';
describe('a map in the front page address', () => {
	it('rounds the center and keeps it apart from search and filters', () => {
		const map = '#map=49.213,8.419,11.62';
		expect(listFragment('', area)).toBe(map);
		const hash = listFragment(search, area);
		expect(hash).toBe(search + '&' + map.slice(1));
		expect(readList(hash)?.position).toEqual({
			center: { latitude: 49.213, longitude: 8.419 },
			zoom: 11.62
		});
		expect(readList(hash)?.shared).toEqual(readList(search)?.shared);
		expect(readList(map)?.shared).toBeNull();
		expect(readList('')?.position).toBeUndefined();
	});
	it('limits zoom and refuses invalid or ambiguous positions', () => {
		expect(listFragment(search, undefined)).toBe(search);
		expect(listFragment(search, { ...area, zoom: NaN })).toBe(search);
		expect(listFragment('', { ...area, zoom: 20 })).toMatch(/,18.00$/);
		expect(listFragment('', { ...area, center: { latitude: 89, longitude: 0 } })).toBe('');
		for (const hash of [
			'#map=',
			'&map=1.000,2.000,3.00',
			'#map=89.000,1.000,2.00',
			'#map=1.000,181.000,2.00',
			'#map=1.000,2.000,18.01',
			'#map=1.000,2.000,3.00&map=1.000,2.000,3.00',
			search + '&map=-1,2,3'
		])
			expect(readList(hash)).toBeNull();
	});
});
