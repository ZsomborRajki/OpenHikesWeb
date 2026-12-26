import { describe, expect, it } from 'vitest';
import { nearbyFrame, trailFragment, readTrailAddress } from './trail-address.ts';

describe('the address of a waymarked trail', () => {
	it('places the map near the hint on the same side of the date line', () => {
		expect(nearbyFrame({ relationId: 42, coordinate: { latitude: 0, longitude: 180 } })).toEqual({
			south: -0.08,
			north: 0.08,
			west: 179.9,
			east: 180.1
		});
	});
	it('keeps the relation and its box center to six decimals', () => {
		const address = {
			relationId: 123456,
			coordinate: { latitude: 45.123456, longitude: -89.000001 }
		};
		expect(trailFragment(address)).toBe('#123456@45.123456,-89.000001');
		expect(readTrailAddress(trailFragment(address))).toEqual(address);
	});
	it.each([
		'#1',
		'#0@0,0',
		'#-1@0,0',
		'#9007199254740992@0,0',
		'#1@90.1,0',
		'#1@0,-180.1',
		'#1@0,1e2',
		'#1@1,2,3'
	])('refuses %s', (hash) => {
		expect(readTrailAddress(hash)).toBeNull();
	});
});
