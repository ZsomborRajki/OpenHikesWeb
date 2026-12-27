import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { stopDetail, stopHeading } from './stop-line.ts';
import { stopAt, type StopRole, type TrailStop } from './trail-draft.ts';

import { Measurements } from '#lib/general/formatting.ts';
const metric = new Measurements('en-US', 'metric', 'celsius');
const START: StopRole = { kind: 'start' };
const MIDDLE: StopRole = { kind: 'stop', number: 3 };
const END: StopRole = { kind: 'end' };

function stop(name = '', heightMeters: number | null = null): TrailStop {
	return { ...stopAt('a', { latitude: 47.7, longitude: 12.9 }), name, heightMeters };
}

describe('stop line', () => {
	it('localizes a generated label while keeping a place with that same name', () => {
		const t = { ...en, spring: 'Quelle' };
		const named = stop('Spring');
		expect(stopHeading(t, named, START, metric)).toBe('Spring');
		expect(stopHeading(t, { ...named, fallback: 'spring' }, START, metric)).toBe('Quelle');
	});
	it('calls a stop by its name wherever it is', () => {
		expect(
			[START, MIDDLE, END].map((role) => stopHeading(en, stop('Kühroint', 1420), role, metric))
		).toEqual(['Kühroint', 'Kühroint', 'Kühroint']);
	});

	it('calls a stop along the way that nothing named by its height, once it is known', () => {
		expect(stopHeading(en, stop('', 1420.4), MIDDLE, metric)).toBe('Point at 1,420 m');
		expect(stopHeading(en, stop(), MIDDLE, metric)).toBe('Stop 3');
	});

	it('calls an end that nothing named by its role, however high it is', () => {
		expect(stopHeading(en, stop('', 1420), START, metric)).toBe('Start');
		expect(stopHeading(en, stop('', 1420), END, metric)).toBe('Destination');
	});

	it('says under a named end what it is, how high, and how far along', () => {
		expect(stopDetail(en, stop('Kühroint', 1420), END, 3400, metric)).toBe(
			'Destination · 1,420 m · 3.4 km'
		);
		expect(stopDetail(en, stop('Kühroint'), START, 0, metric)).toBe('Start');
	});

	it('says nothing twice: no height the heading gave, and no role the heading is', () => {
		expect(stopDetail(en, stop('', 1420), MIDDLE, 900, metric)).toBe('0.9 km');
		expect(stopDetail(en, stop('', 1420), START, 0, metric)).toBe('1,420 m');
		expect(stopDetail(en, stop('Kühroint', 1420), MIDDLE, 0, metric)).toBe('1,420 m');
	});

	it('has nothing to say under an unnamed start with no height', () => {
		expect(stopDetail(en, stop(), START, 0, metric)).toBeNull();
	});
});
