import { describe, expect, it, vi } from 'vitest';
import {
	Measurements,
	formatDateTime,
	formatDay,
	formatDistance,
	formatDuration,
	formatElapsed,
	formatElevation,
	formatList,
	formatPercent
} from './formatting.ts';

const LOCALE = 'en-US';

describe('formatting', () => {
	it('reuses formatters across a localized list, separating language, units, rounding and width', () => {
		using dates = vi.spyOn(Intl, 'DateTimeFormat');
		using numbers = vi.spyOn(Intl, 'NumberFormat');
		const miles = new Measurements('en-US', 'us', 'fahrenheit');
		for (let i = 0; i < 1000; i++) {
			formatDay('2026-09-06', 'en-US');
			miles.distance(4000 + i);
			miles.elevation(i);
		}
		expect(dates.mock.calls.length).toBeLessThanOrEqual(1);
		expect(numbers.mock.calls.length).toBeLessThanOrEqual(2);
		expect(miles.distance(4000, 'long')).toBe('2.5 miles');
		expect(miles.distance(20000)).toBe('12 mi');
		expect(miles.distance(1)).toBe('3 ft');
		expect(miles.distance(10)).toBe('30 ft');
		expect(miles.distance(100)).toBe('350 ft');
		expect(new Measurements('de-DE', 'metric', 'celsius').distance(4200)).toBe('4,2 km');
		expect(miles.distance(4200)).toBe('2.6 mi');
	});

	it('keeps short and spoken units separate in the default locale', () => {
		const locale = new Intl.NumberFormat().resolvedOptions().locale;
		expect(formatDistance(180)).toBe(formatDistance(180, locale));
		expect(formatElevation(170, undefined, 'long')).toBe(formatElevation(170, locale, 'long'));
		expect(formatElevation(170)).toBe(formatElevation(170, locale));
	});
	it.each([
		['en-US', 'us', '3.1 mph'],
		['en-GB', 'uk', '3.1 mph'],
		['de-DE', 'metric', '5,0 km/h'],
		['ja-JP', 'metric', '5.0 km/h']
	] as const)(
		'uses the road speed unit in %s, to tenths as in SpeedFormatTests.swift',
		(locale, road, expected) => {
			expect(new Measurements(locale, road, 'celsius').speed(1.3888888)).toBe(expected);
		}
	);

	it.each([
		[0, '0 m'],
		[849.6, '850 m'],
		[999.6, '1 km'],
		[1000, '1 km'],
		[12_345, '12.3 km'],
		[123_456, '123 km']
	])('writes %d meters of distance as %s', (meters, expected) => {
		expect(formatDistance(meters, LOCALE)).toBe(expected);
	});

	it('writes a height in whole meters, grouped as the locale groups', () => {
		expect(formatElevation(1240.4, LOCALE)).toBe('1,240 m');
		expect(formatElevation(1240.4, 'de-DE')).toBe('1.240 m');
	});

	it.each([
		[2700, '45 min'],
		[7500, '2 hr 5 min'],
		[7200, '2 hr'],
		[29, '0 min']
	])('writes %d seconds as %s', (seconds, expected) => {
		expect(formatDuration(seconds, LOCALE)).toBe(expected);
	});

	it.each([
		[0, '0 sec'],
		[25, '25 sec'],
		[59.9, '1 min'],
		[750, '12 min 30 sec'],
		[3450, '57 min 30 sec'],
		[3599.5, '1 hr'],
		[7800, '2 hr 10 min']
	])('keeps elapsed time precise at %d seconds', (seconds, expected) => {
		expect(formatElapsed(seconds, LOCALE)).toBe(expected);
	});

	it('writes a share as a whole percent, as the locale writes one', () => {
		expect(formatPercent(0, LOCALE)).toBe('0%');
		expect(formatPercent(0.15, LOCALE)).toBe('15%');
		expect(formatPercent(0.874, LOCALE)).toBe('87%');
		expect(formatPercent(0.4, 'de-DE')).toBe('40\u00a0%');
	});

	it('joins a list in the language of the page', () => {
		expect(formatList(['Kies', 'Asphalt'], 'de')).toBe('Kies und Asphalt');
		expect(formatList(['a', 'b', 'c'], 'ja')).toBe('a、b、c');
		expect(formatList(['62% Gravel', '30% Ground', '8% Unknown'])).toBe(
			'62% Gravel, 30% Ground, and 8% Unknown'
		);
		expect(formatList(['40\u00a0% Gravel', '60\u00a0% Ground'])).toBe(
			'40\u00a0% Gravel and 60\u00a0% Ground'
		);
		expect(formatList(['100% Paved'])).toBe('100% Paved');
	});

	it('writes a day as the locale writes it, whatever the time zone', () => {
		expect(formatDay('2026-09-06', LOCALE)).toBe('September 6, 2026');
		expect(formatDay('2026-01-01', 'de-DE')).toBe('1. Januar 2026');
	});

	it('writes a moment as a short day and time, in the time zone asked for', () => {
		const moment = new Date(Date.UTC(2026, 11, 3, 15, 5));

		// ICU puts a space or a narrow one before the meridiem, by its version.
		expect(formatDateTime(moment, LOCALE, 'UTC')).toMatch(/^Dec 3, 2026, 3:05\sPM$/);
		expect(formatDateTime(moment, 'de-DE', 'Europe/Berlin')).toBe('03.12.2026, 16:05');
	});
});
