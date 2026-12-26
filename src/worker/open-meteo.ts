import type { Coordinate } from '#lib/general/geodesy.ts';
import { arrayAt, objectAt, rawStringAt, type Fields } from '#lib/hikes/document-fields.ts';
import { localDay, type Forecast } from '#lib/hikes/weather.ts';

// Keep a single location, seven days and ten variables to spend one
// call under https://open-meteo.com/en/pricing.
export function forecastURL(at: Coordinate) {
	const url = new URL('https://api.open-meteo.com/v1/forecast');
	url.search = new URLSearchParams({
		latitude: String(at.latitude),
		longitude: String(at.longitude),
		timezone: 'auto',
		forecast_days: '7',
		wind_speed_unit: 'kmh',
		hourly: 'temperature_2m,weather_code,wind_speed_10m,precipitation_probability',
		daily: 'temperature_2m_min,temperature_2m_max,weather_code,wind_speed_10m_max,sunrise,sunset'
	}).toString();
	return url;
}

// WMO interpretation codes from https://open-meteo.com/en/docs.
const conditions = new Map<number, string>([
	[0, 'Clear'],
	[1, 'Mostly clear'],
	[2, 'Partly cloudy'],
	[3, 'Overcast'],
	[45, 'Fog'],
	[48, 'Rime fog'],
	[51, 'Light drizzle'],
	[53, 'Drizzle'],
	[55, 'Heavy drizzle'],
	[56, 'Freezing drizzle'],
	[57, 'Heavy freezing drizzle'],
	[61, 'Light rain'],
	[63, 'Rain'],
	[65, 'Heavy rain'],
	[66, 'Freezing rain'],
	[67, 'Heavy freezing rain'],
	[71, 'Light snow'],
	[73, 'Snow'],
	[75, 'Heavy snow'],
	[77, 'Snow grains'],
	[80, 'Light showers'],
	[81, 'Showers'],
	[82, 'Violent showers'],
	[85, 'Snow showers'],
	[86, 'Heavy snow showers'],
	[95, 'Thunderstorms'],
	[96, 'Thunderstorms with hail'],
	[99, 'Thunderstorms with heavy hail']
]);

function reading(value: unknown, min: number, max: number) {
	if (typeof value !== 'number' || !(value >= min && value <= max))
		throw new Error('Invalid reading');
	return value;
}

function condition(fields: Fields, index: number) {
	const code = reading(arrayAt(fields, 'weather_code', 'forecast')[index], 0, 99);
	const name = conditions.get(code);
	if (!name) throw new Error('Unknown weather code');
	return name;
}

function clock(value: unknown, day: string) {
	if (
		typeof value !== 'string' ||
		!value.startsWith(day + 'T') ||
		!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
	)
		throw new Error('Invalid local time');
	return value.slice(11);
}

function daylight(value: unknown, day: string) {
	return value === null ? null : clock(value, day);
}

function days(fields: Fields, today: string) {
	return Array.from({ length: 7 }, (_, i) => {
		const day = new Date(Date.parse(today) + i * 86400000).toISOString().slice(0, 10);
		if (arrayAt(fields, 'time', 'daily')[i] !== day) throw new Error('Missing forecast day');
		const low = reading(arrayAt(fields, 'temperature_2m_min', 'daily')[i], -120, 80);
		return {
			day,
			low,
			high: reading(arrayAt(fields, 'temperature_2m_max', 'daily')[i], low, 80),
			condition: condition(fields, i),
			wind: reading(arrayAt(fields, 'wind_speed_10m_max', 'daily')[i], 0, 500),
			sunrise: daylight(arrayAt(fields, 'sunrise', 'daily')[i], day),
			sunset: daylight(arrayAt(fields, 'sunset', 'daily')[i], day)
		};
	});
}

function hours(fields: Fields, today: string) {
	const times = arrayAt(fields, 'time', 'hourly');
	const result = [];
	for (const [i, time] of times.entries()) {
		if (typeof time === 'string' && !time.startsWith(today)) break;
		const chance = arrayAt(fields, 'precipitation_probability', 'hourly')[i];
		result.push({
			time: clock(time, today),
			temperature: reading(arrayAt(fields, 'temperature_2m', 'hourly')[i], -120, 80),
			condition: condition(fields, i),
			wind: reading(arrayAt(fields, 'wind_speed_10m', 'hourly')[i], 0, 500),
			chance: chance === null ? null : reading(chance, 0, 100)
		});
	}
	if (result.length < 23 || result.length > 25) throw new Error('Incomplete day');
	return result;
}

export function forecast(raw: unknown, issued: number): Forecast {
	const fields = objectAt(raw, 'forecast');
	const zone = rawStringAt(fields, 'timezone', 'forecast');
	const today = localDay(zone, issued);
	return {
		issued,
		zone,
		days: days(objectAt(fields.daily, 'daily'), today),
		hours: hours(objectAt(fields.hourly, 'hourly'), today)
	};
}
