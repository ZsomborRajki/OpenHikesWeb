import { localDay, rounded, type ReadWeather, type Weather } from '../weather.ts';

// The forecast is optional. A failed request or an incompatible response
// during a deploy should leave the rest of the hike alone.
export function httpWeather(
	send: (url: string, options: RequestInit) => Promise<Response>
): ReadWeather {
	return async (at, signal) => {
		try {
			const response = await send('/api/weather', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(rounded(at)),
				signal: AbortSignal.any([signal, AbortSignal.timeout(16000)]),
				cache: 'no-store',
				credentials: 'omit',
				referrerPolicy: 'no-referrer',
				redirect: 'error'
			});
			if (!response.ok) return null;
			const weather = (await response.json()) as Weather;
			return usable(weather) ? weather : null;
		} catch {
			return null;
		}
	};
}

function usable({ zone, days, hours, issued, checked, served, warnings }: Weather) {
	return (
		typeof zone === 'string' &&
		Number.isFinite(issued) &&
		checked <= served &&
		Number.isFinite(checked) &&
		days.length === 7 &&
		days[0]?.day === localDay(zone, served) &&
		days.every((day) =>
			[day.low, day.high, day.wind, Date.parse(day.day)].every(Number.isFinite)
		) &&
		hours.length >= 23 &&
		hours.length <= 25 &&
		hours.every((hour) => Number.isFinite(hour.wind) && Number.isFinite(hour.temperature)) &&
		usableWarnings(warnings)
	);
}
function usableWarnings(warnings: Weather['warnings']) {
	return (
		warnings === 'outside' ||
		warnings === 'unavailable' ||
		warnings.every(
			(warning) =>
				Number.isFinite(warning.expires) &&
				(warning.ends === undefined || Number.isFinite(warning.ends)) &&
				typeof warning.description === 'string'
		)
	);
}
