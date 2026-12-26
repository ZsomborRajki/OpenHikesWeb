// WidgetFormat in TrailWidgetMetric.swift asks Foundation for .road and
// .weather independently. Intl formats units but has no usage selector.
// These are the regions where Foundation's 5 km and 10°C probes differ.
export type Road = 'metric' | 'us' | 'uk';
export type Temperature = 'celsius' | 'fahrenheit';

const FAHRENHEIT = ['BS', 'BZ', 'KY', 'PR', 'PW', 'US'];
export const METERS_PER_MILE = 1609.344;
export const METERS_PER_FOOT = 0.3048;
export const METERS_PER_YARD = 3 * METERS_PER_FOOT;

export function regionalUnits(language: string): { road: Road; temperature: Temperature } {
	const locale = new Intl.Locale(language);
	const extensions =
		locale
			.toString()
			.split('-x-')[0]
			?.split('-u-')[1]
			?.split(/-[a-z0-9]-/)[0] ?? '';
	const override = /(?:^|-)rg-([a-z]{2}|\d{3})zzzz(?:-|$)/.exec(extensions)?.[1];
	const region = override?.toUpperCase() ?? locale.maximize().region ?? '';
	const system = /(?:^|-)ms-(metric|ussystem|uksystem)(?:-|$)/.exec(extensions)?.[1];
	const temperature = /(?:^|-)mu-(celsius|fahrenhe)(?:-|$)/.exec(extensions)?.[1];
	return {
		road: roadUnits(region, system),
		temperature: weatherUnits(region, system, temperature)
	};
}

function roadUnits(region: string, system?: string): Road {
	if (system === 'metric') return 'metric';
	if (region === 'GB') return 'uk';
	if (region === 'US' || system === 'ussystem') return 'us';
	return 'metric';
}

function weatherUnits(region: string, system?: string, override?: string): Temperature {
	if (override === 'celsius') return 'celsius';
	if (override === 'fahrenhe') return 'fahrenheit';
	if (system === 'metric') return 'celsius';
	return system === 'ussystem' || FAHRENHEIT.includes(region) ? 'fahrenheit' : 'celsius';
}

// The largest step that fits. Choose it in display units before converting
// back to the meters that locate a tick or set a map bar's width.
export function roundStep(limit: number): number {
	const unit = 10 ** Math.floor(Math.log10(limit));
	return unit * (limit >= 5 * unit ? 5 : limit >= 2 * unit ? 2 : 1);
}

export function distanceStep(limitMeters: number, road: Road): number {
	if (road === 'metric') return roundStep(limitMeters);
	const short = road === 'uk' ? METERS_PER_YARD : METERS_PER_FOOT;
	const unit = limitMeters >= METERS_PER_MILE / 2 ? METERS_PER_MILE : short;
	return unit * roundStep(limitMeters / unit);
}
