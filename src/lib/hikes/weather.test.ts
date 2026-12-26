import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, it, expect } from 'vitest';
import { forecastPoint, conditionName, conditions } from './weather.ts';
import { formatWind, formatWeekday, formatTemperature } from '#lib/general/formatting.ts';

describe('the forecast point', () => {
	it('measures along the route, skipping a pause and crossing the date line the short way', () => {
		expect(
			forecastPoint([
				{ latitude: 0, longitude: 10 },
				{ latitude: 0, longitude: 11 },
				{ latitude: 0, longitude: 179, startsSegment: true },
				{ latitude: 0, longitude: -178 }
			])
		).toEqual({ latitude: 0, longitude: -180 });
		expect(forecastPoint([])).toBeNull();
	});
	it('recognizes every forecast code and preserves unknown data', () => {
		for (const value of conditions.values()) expect(conditionName(en, value)).toBe(value);
		expect(conditionName({ ...en, weather0: 'Klar' }, 'Clear')).toBe('Klar');
		expect(conditionName(en, 'Custom condition')).toBe('Custom condition');
	});
	it('formats figures and local calendar days in the reader’s locale', () => {
		expect(formatWind(11.9, 'en-GB')).toContain('12');
		expect(formatTemperature(-1.3, 'en-GB')).toContain('-1');
		expect(formatWeekday('2026-12-26', 'en-GB')).toContain('Sat');
	});
});
