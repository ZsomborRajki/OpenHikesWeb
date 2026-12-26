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
		timeformat: 'unixtime',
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

// Only the dates use the response's fixed offset. For the actual instants
// use the route's time zone, including changes within the forecast week.
function calendar(zone: string, issued: number, rawOffset: unknown) {
	const offset = reading(rawOffset, -43200, 50400);
	const today = localDay(zone, issued);
	const start = Date.parse(today) / 1000 - offset;
	const clock = new Intl.DateTimeFormat('en-GB', {
		timeZone: zone,
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	});
	const date = new Intl.DateTimeFormat('sv-SE', {
		timeZone: zone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	});
	return {
		today,
		start,
		offset,
		time: (seconds: number) => clock.format(seconds * 1000),
		date: (seconds: number) => date.format(seconds * 1000)
	};
}
type Calendar = ReturnType<typeof calendar>;

function daylight(bucket: number, rise: unknown, set: unknown, local: Calendar) {
	const event = (v: unknown) =>
		v === null || v === 0 ? null : reading(v, bucket - 86400, bucket + 172800);
	const sunrise = event(rise);
	const sunset = event(set);
	// As in Android's OpenMeteoResponseDecoder, a polar night can
	// arrive as two identical midnights, and a polar day as a 24h span.
	if (sunrise !== null && sunset !== null && (sunset <= sunrise || sunset - sunrise >= 86400))
		return { sunrise: null, sunset: null };
	return {
		sunrise: sunrise === null || sunrise === bucket ? null : local.time(sunrise),
		sunset: sunset === null || sunset === bucket ? null : local.time(sunset)
	};
}

function days(fields: Fields, local: Calendar) {
	return Array.from({ length: 7 }, (_, i) => {
		const bucket = local.start + i * 86400;
		if (arrayAt(fields, 'time', 'daily')[i] !== bucket) throw new Error('Missing forecast day');
		const day = new Date((bucket + local.offset) * 1000).toISOString().slice(0, 10);
		const low = reading(arrayAt(fields, 'temperature_2m_min', 'daily')[i], -120, 80);
		return {
			day,
			low,
			high: reading(arrayAt(fields, 'temperature_2m_max', 'daily')[i], low, 80),
			condition: condition(fields, i),
			wind: reading(arrayAt(fields, 'wind_speed_10m_max', 'daily')[i], 0, 500),
			...daylight(
				bucket,
				arrayAt(fields, 'sunrise', 'daily')[i],
				arrayAt(fields, 'sunset', 'daily')[i],
				local
			)
		};
	});
}

function hours(fields: Fields, local: Calendar) {
	const times = arrayAt(fields, 'time', 'hourly');
	if (times.length !== 168 || times.some((t, i) => t !== local.start + i * 3600))
		throw new Error('Invalid hourly timeline');
	const result = [];
	for (let i = 0; i < times.length; i++) {
		const instant = local.start + i * 3600;
		const date = local.date(instant);
		if (date < local.today) continue;
		if (date !== local.today) break;
		const chance = arrayAt(fields, 'precipitation_probability', 'hourly')[i];
		result.push({
			time: local.time(instant),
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
	const local = calendar(zone, issued, fields.utc_offset_seconds);
	return {
		issued,
		zone,
		days: days(objectAt(fields.daily, 'daily'), local),
		hours: hours(objectAt(fields.hourly, 'hourly'), local)
	};
}
