//
// Figures as the reader's locale writes them. Every screen formats through
// here, so a distance reads the same in a list, a statistic and a chart.
//

import {
	METERS_PER_MILE,
	METERS_PER_FOOT,
	METERS_PER_YARD,
	type Road,
	type Temperature
} from './units.ts';

type Width = 'long' | 'short';
const METERS_PER_KILOMETER = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
/** Past this a tenth of a kilometer is noise. */
const WHOLE_KILOMETERS_FROM = 100;

/** "850 m" below a kilometer, "12.4 km" above. */
export function formatDistance(meters: number, locale?: string, width: Width = 'short'): string {
	// The unit is chosen by the figure that is written, so 999.6 m is "1 km" and never "1,000 m".
	const wholeMeters = Math.round(meters);
	if (wholeMeters < METERS_PER_KILOMETER) return formatUnit(wholeMeters, 'meter', 0, locale, width);
	const kilometers = meters / METERS_PER_KILOMETER;
	return formatUnit(
		kilometers,
		'kilometer',
		kilometers < WHOLE_KILOMETERS_FROM ? 1 : 0,
		locale,
		width
	);
}

/** A height or a climb, in whole meters: "1,240 m". */
export function formatElevation(meters: number, locale?: string, width: Width = 'short'): string {
	return formatUnit(Math.round(meters), 'meter', 0, locale, width);
}

/** "45 min" below an hour, "2 hr 5 min" above, and "2 hr" on the hour. */
export function formatDuration(seconds: number, locale?: string): string {
	const totalMinutes = Math.round(seconds / SECONDS_PER_MINUTE);
	const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
	const minutes = totalMinutes % MINUTES_PER_HOUR;
	if (hours === 0) return formatUnit(minutes, 'minute', 0, locale);
	if (minutes === 0) return formatUnit(hours, 'hour', 0, locale);
	return `${formatUnit(hours, 'hour', 0, locale)} ${formatUnit(minutes, 'minute', 0, locale)}`;
}

// A list can repeat the same three formats thousands of times. Retain
// only the current locale and a bounded set of unit and rounding options.
// Neither a formatted value nor its underlying measurement is cached.
let day: { locale: string | undefined; format: Intl.DateTimeFormat } | undefined;
function dayFormat(locale?: string) {
	if (!day || day.locale !== locale)
		day = {
			locale,
			format: new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' })
		};
	return day.format;
}

let unitLocale: string | undefined;
const units = new Map<string, Intl.NumberFormat>();
function unitFormat(
	locale: string | undefined,
	unit: string,
	width: Width,
	options: Intl.NumberFormatOptions
) {
	if (locale !== unitLocale) {
		units.clear();
		unitLocale = locale;
	}
	const key = [
		unit,
		width,
		options.roundingMode,
		options.maximumFractionDigits,
		options.roundingIncrement
	].join('/');
	let formatter = units.get(key);
	if (!formatter) {
		formatter = new Intl.NumberFormat(locale, {
			style: 'unit',
			unit,
			unitDisplay: width,
			...options
		});
		units.set(key, formatter);
	}
	return formatter;
}

// HikeFormat picks the units by the nearest second, then rounds
// the displayed unit to nearest even. Keep other screens unchanged.
export function formatMovingTime(seconds: number, locale: string) {
	const unit =
		Math.round(seconds) >= SECONDS_PER_MINUTE * MINUTES_PER_HOUR ? SECONDS_PER_MINUTE : 1;
	const value = seconds / unit;
	const whole = Math.floor(value);
	const rounded = value - whole === 0.5 && whole % 2 === 0 ? whole : Math.round(value);
	return formatElapsed(rounded * unit, locale);
}

/** HikeFormat.duration keeps seconds for pauses and stretches shorter than an hour. */
export function formatElapsed(seconds: number, locale?: string): string {
	const rounded = Math.round(seconds);
	if (rounded >= SECONDS_PER_MINUTE * MINUTES_PER_HOUR) return formatDuration(seconds, locale);
	const minutes = Math.floor(rounded / SECONDS_PER_MINUTE);
	const remainder = rounded % SECONDS_PER_MINUTE;
	if (!remainder && minutes) return formatUnit(minutes, 'minute', 0, locale);
	const tail = formatUnit(remainder, 'second', 0, locale);
	return minutes ? `${formatUnit(minutes, 'minute', 0, locale)} ${tail}` : tail;
}

/**
 * A calendar day, "2026-09-06", as the locale writes it: "September 6,
 * 2026". The document carries no time of day, so the day is read and
 * written in UTC, where no time zone can move it to the day before.
 */
export function formatDay(day: string, locale?: string): string {
	// A day the share document's reader has already checked: three numbers.
	const [year, month, date] = day.split('-').map(Number) as [number, number, number];
	return dayFormat(locale).format(Date.UTC(year, month - 1, date));
}

/** A share as a whole percent, as the locale writes one: 0.15 is "15%", or "15 %". */
export function formatPercent(fraction: number, locale?: string): string {
	return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(
		fraction
	);
}

export function formatList(items: readonly string[], locale = 'en'): string {
	return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items);
}

/**
 * A moment as the locale writes a day and a time, both short: "Dec 3, 2026,
 * 4:05 PM". In the reader's own time zone, unless `timeZone` names another.
 */
export function formatDateTime(date: Date, locale?: string, timeZone?: string): string {
	return new Intl.DateTimeFormat(locale, {
		dateStyle: 'medium',
		timeStyle: 'short',
		...(timeZone === undefined ? {} : { timeZone })
	}).format(date);
}

function formatUnit(
	value: number,
	unit:
		| 'foot'
		| 'yard'
		| 'mile'
		| 'mile-per-hour'
		| 'fahrenheit'
		| 'meter'
		| 'kilometer'
		| 'minute'
		| 'second'
		| 'hour'
		| 'celsius'
		| 'kilometer-per-hour',
	fractionDigits: number,
	locale: string | undefined,
	unitDisplay: Width = 'short'
): string {
	return unitFormat(locale, unit, unitDisplay, { maximumFractionDigits: fractionDigits }).format(
		value
	);
}

export function formatTemperature(value: number, locale?: string) {
	return formatUnit(value, 'celsius', 0, locale);
}

export function formatWind(value: number, locale?: string) {
	return formatUnit(value, 'kilometer-per-hour', 0, locale);
}

export function formatWeekday(day: string, locale?: string) {
	return new Intl.DateTimeFormat(locale, {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC'
	}).format(Date.parse(day));
}

// Probed with Foundation's .road usage, as in TrailWidgetMetric.swift.
const SHORT_ROADS = {
	metric: { unit: 'meter', meters: 1 },
	us: { unit: 'foot', meters: METERS_PER_FOOT },
	uk: { unit: 'yard', meters: METERS_PER_YARD }
};

function shortRoadRounding(value: number, metric: boolean): Intl.NumberFormatOptions {
	return {
		maximumFractionDigits: 0,
		roundingIncrement: value < 10 ? 1 : value < (metric ? 300 : 100) ? 10 : 50
	};
}

/** One screen's presentation only. The Worker always writes its metric preview. */
export class Measurements {
	readonly locale: string;
	readonly road: Road;
	readonly degrees: Temperature;

	constructor(locale: string, road: Road, degrees: Temperature) {
		this.locale = locale;
		this.road = road;
		this.degrees = degrees;
	}

	// Keep meter precision for edits, component lengths and location
	// accuracy. Route totals use WidgetFormat.length's .road rounding.
	distance(meters: number, width: Width = 'short'): string {
		return this.road === 'metric'
			? formatDistance(meters, this.locale, width)
			: this.roadDistance(meters, width);
	}

	roadDistance(meters: number, width: Width = 'short'): string {
		const metric = this.road === 'metric';
		const long = meters / (metric ? METERS_PER_KILOMETER : METERS_PER_MILE);
		const local = SHORT_ROADS[this.road];
		const short = meters / local.meters;
		const large = long >= (metric ? 0.9 : 0.5);
		const unit = large ? (metric ? 'kilometer' : 'mile') : local.unit;
		return unitFormat(this.locale, unit, width, {
			roundingMode: 'halfEven',
			...(large
				? { maximumFractionDigits: long < 1 ? 2 : long < 10 ? 1 : 0 }
				: shortRoadRounding(short, metric))
		}).format(large ? long : short);
	}

	// LibraryTotals writes zero in the chart's unit, even on an empty month.
	totalDistance(meters: number) {
		return meters === 0 ? this.filterBound(0) : this.roadDistance(meters);
	}

	filterBound(value: number): string {
		return formatUnit(value, this.road === 'metric' ? 'kilometer' : 'mile', 3, this.locale);
	}

	axisDistance(meters: number, miles: boolean, width: Width = 'short'): string {
		if (this.road === 'metric')
			return formatUnit(
				meters >= 1000 ? meters / 1000 : meters,
				meters >= 1000 ? 'kilometer' : 'meter',
				meters >= 1000 ? 3 : 0,
				this.locale,
				width
			);
		if (miles) return formatUnit(meters / METERS_PER_MILE, 'mile', 3, this.locale, width);
		return this.road === 'uk'
			? formatUnit(meters / METERS_PER_YARD, 'yard', 0, this.locale, width)
			: formatUnit(meters / METERS_PER_FOOT, 'foot', 0, this.locale, width);
	}

	elevation(meters: number, width: Width = 'short'): string {
		if (this.road === 'metric') return formatElevation(meters, this.locale, width);
		return formatUnit(meters / METERS_PER_FOOT, 'foot', 0, this.locale, width);
	}

	temperature(celsius: number): string {
		if (this.degrees === 'celsius') return formatTemperature(celsius, this.locale);
		return formatUnit(celsius * 1.8 + 32, 'fahrenheit', 0, this.locale);
	}

	// HikeFormat.speed uses road units and always shows tenths.
	speed(metersPerSecond: number): string {
		const metric = this.road === 'metric';
		return new Intl.NumberFormat(this.locale, {
			style: 'unit',
			unit: metric ? 'kilometer-per-hour' : 'mile-per-hour',
			minimumFractionDigits: 1,
			maximumFractionDigits: 1,
			roundingMode: 'halfEven'
		}).format(metersPerSecond * (3600 / (metric ? METERS_PER_KILOMETER : METERS_PER_MILE)));
	}

	wind(kph: number): string {
		if (this.road === 'metric') return formatWind(kph, this.locale);
		return formatUnit((kph * 1000) / METERS_PER_MILE, 'mile-per-hour', 0, this.locale);
	}
}
