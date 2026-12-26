import type { Weather } from './weather.ts';

export const noon = Date.parse('2026-12-26T12:00Z');

export function snapshot(warnings: Weather['warnings'] = 'outside'): Weather {
	return {
		issued: noon,
		checked: noon,
		served: noon,
		zone: 'Europe/Vienna',
		warnings,
		hours: Array.from({ length: 24 }, (_, i) => ({
			time: String(i).padStart(2, '0') + ':00',
			temperature: i,
			condition: 'Clear',
			wind: 15,
			chance: 20
		})),
		days: Array.from({ length: 7 }, (_, i) => ({
			day: new Date(noon + i * 86400000).toISOString().slice(0, 10),
			low: 1,
			high: 8,
			wind: 17,
			sunrise: '07:05',
			sunset: '16:21',
			condition: 'Clear'
		}))
	};
}
