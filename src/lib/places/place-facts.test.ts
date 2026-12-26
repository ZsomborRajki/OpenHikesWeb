import { describe, expect, it } from 'vitest';
import { placeElevation } from './place-facts.ts';

describe('place elevations', () => {
	it.each([
		['721 m', 721],
		[' -1.5m', -1.5],
		['682', 682],
		['721 ft', null],
		['m', null],
		['unknown', null]
	] as const)('reads %s only in meters', (value, meters) => {
		expect(placeElevation(value)).toBe(meters);
	});
});
