import { describe, expect, it } from 'vitest';
import { regionalUnits } from './units.ts';
import { Measurements } from './formatting.ts';

describe('regional units', () => {
	it.each([
		['en-US', 'us', 'fahrenheit'],
		['en-US-u-rg-419zzzz', 'us', 'fahrenheit'],
		['en', 'us', 'fahrenheit'],
		['en-GB', 'uk', 'celsius'],
		['de-DE', 'metric', 'celsius'],
		['en-LR', 'metric', 'celsius'],
		['my-MM', 'metric', 'celsius'],
		['es-PR', 'metric', 'fahrenheit'],
		['en-US-u-ms-metric', 'metric', 'celsius'],
		['en-CA-u-ms-ussystem', 'us', 'fahrenheit'],
		['en-CA-u-ms-uksystem', 'metric', 'celsius'],
		['en-US-u-rg-gbzzzz', 'uk', 'celsius'],
		['en-CA-u-rg-uszzzz', 'us', 'fahrenheit'],
		['en-US-u-mu-celsius', 'us', 'celsius'],
		['en-GB-u-mu-fahrenhe', 'uk', 'fahrenheit'],
		['en-GB-x-u-ms-metric', 'uk', 'celsius']
	])('follows Foundation road and weather usage in %s', (language, road, temperature) => {
		expect(regionalUnits(language)).toEqual({ road, temperature });
	});
	it('uses short road distances from Foundation and always gives heights in feet in Britain and the US', () => {
		const us = new Measurements('en-US', 'us', 'fahrenheit');
		const uk = new Measurements('en-GB', 'uk', 'celsius');
		expect([1, 20, 50, 500, 1000, 5257, 20222].map((d) => us.distance(d))).toEqual([
			'3 ft',
			'70 ft',
			'150 ft',
			'1,650 ft',
			'0.62 mi',
			'3.3 mi',
			'13 mi'
		]);
		expect([1, 20, 50, 500, 1000, 5257].map((d) => uk.distance(d))).toEqual([
			'1 yd',
			'20 yd',
			'50 yd',
			'550 yd',
			'0.62 mi',
			'3.3 mi'
		]);
		expect(uk.elevation(721)).toBe('2,365 ft');
		expect(us.elevation(-200)).toBe('-656 ft');
		expect(us.filterBound(3.5)).toBe('3.5 mi');
		expect(us.wind(17)).toBe('11 mph');
		expect(us.temperature(1)).toBe('34°F');
		expect(uk.temperature(1)).toBe('1°C');
		expect(uk.axisDistance(91.44, false)).toBe('100 yd');
		expect(us.axisDistance(30.48, false)).toBe('100 ft');
		expect(us.axisDistance(804.672, true)).toBe('0.5 mi');
	});
	it('keeps the number locale when a reader changes the units', () => {
		const changed = new Measurements('de-DE', 'us', 'celsius');
		expect(changed.distance(5257)).toContain('3,3');
		const metric = new Measurements('en-US', 'metric', 'celsius');
		expect(metric.filterBound(5.633)).toBe('5.633 km');
		expect(metric.wind(17)).toBe('17 km/h');
		expect(metric.elevation(721)).toBe('721 m');
		expect(metric.roadDistance(333)).toBe('350 m');
		expect(metric.roadDistance(15208)).toBe('15 km');
		expect(metric.roadDistance(905)).toBe('0.9 km');
		expect(metric.roadDistance(125)).toBe('120 m');
		expect(metric.distance(333, 'long')).toBe('333 meters');
		expect(metric.distance(5257)).toBe('5.3 km');
		expect(metric.axisDistance(1500, false)).toBe('1.5 km');
		expect(metric.axisDistance(500, false)).toBe('500 m');
		expect(metric.axisDistance(2538.24, false, 'long')).toBe('2.538 kilometers');
	});
});
