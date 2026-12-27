import { describe, expect, it } from 'vitest';
import { ALL_TRAILS } from './trail-filters.ts';
import { searchArea, searchFragment, readSearch } from './trail-search-link.ts';

describe('the link to a trail search', () => {
	it('rounds outwards across the date line and carries every choice', () => {
		const area = searchArea({
			center: { latitude: 0.03123, longitude: 539.99985 },
			bounds: { north: 0.04512, south: 0.01734, west: 539.98112, east: 540.01858 }
		});
		const filters = {
			minimum: 8.5,
			maximum: 15,
			loops: true,
			network: 'lwn',
			color: 'red',
			sort: 'length'
		} as const;
		const hash = searchFragment(area, filters);
		expect(hash).toBe(
			'#search=0.017,179.981,0.046,180.019,0.031,180&min=8.5&max=15&loops=1&network=lwn&color=red&sort=length'
		);
		expect(readSearch(hash)).toEqual({ area, filters });
	});
	it('accepts the default choices but rejects malformed or unsafe searches', () => {
		const hash = '#search=49,8,49.5,9,49.25,8.5';
		expect(readSearch(hash)?.filters).toEqual(ALL_TRAILS);
		for (const tail of [
			'&network=all',
			'&color=pink',
			'&sort=long',
			'&loops=true',
			'&extra=1',
			'&min=1&min=2',
			'&max=-1',
			'a'.repeat(256)
		])
			expect(readSearch(hash + tail)).toBeNull();
		for (const value of [
			'',
			'0,0,1,1,1',
			'a,0,1,1,0,0',
			'0,0,1,1,0,2',
			'-89,0,-87,1,-88,0',
			'0,0,9,9,1,1',
			'0,0,0,1,0,0'
		])
			expect(readSearch('#search=' + value)).toBeNull();
		expect(readSearch('#29768@49.35,8.27')).toBeNull();
	});
});
