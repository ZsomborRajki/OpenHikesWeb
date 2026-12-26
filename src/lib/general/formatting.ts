//
// Figures as the reader's locale writes them. Every screen formats through
// here, so a distance reads the same in a list, a statistic and a chart.
//
// `locale` is a parameter only so a test can pin it; screens leave it out and
// get the browser's.
//

const METERS_PER_KILOMETER = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
/** Past this a tenth of a kilometer is noise. */
const WHOLE_KILOMETERS_FROM = 100;

/** "850 m" below a kilometer, "12.4 km" above. */
export function formatDistance(meters: number, locale?: string): string {
	// The unit is chosen by the figure that is written, so 999.6 m is "1 km" and never "1,000 m".
	const wholeMeters = Math.round(meters);
	if (wholeMeters < METERS_PER_KILOMETER) return formatUnit(wholeMeters, 'meter', 0, locale);
	const kilometers = meters / METERS_PER_KILOMETER;
	return formatUnit(kilometers, 'kilometer', kilometers < WHOLE_KILOMETERS_FROM ? 1 : 0, locale);
}

/** A height or a climb, in whole meters: "1,240 m". */
export function formatElevation(meters: number, locale?: string): string {
	return formatUnit(Math.round(meters), 'meter', 0, locale);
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

// Only cache the browser defaults. A library page repeats these thousands of times.
const dayFormat = (locale?: string) =>
	new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' });
const defaultDay = dayFormat();
const defaultUnits = new Map<string, Intl.NumberFormat>();

/**
 * A calendar day, "2026-09-06", as the locale writes it: "September 6,
 * 2026". The document carries no time of day, so the day is read and
 * written in UTC, where no time zone can move it to the day before.
 */
export function formatDay(day: string, locale?: string): string {
	// A day the share document's reader has already checked: three numbers.
	const [year, month, date] = day.split('-').map(Number) as [number, number, number];
	return (locale === undefined ? defaultDay : dayFormat(locale)).format(
		Date.UTC(year, month - 1, date)
	);
}

/** A share as a whole percent, as the locale writes one: 0.15 is "15%", or "15 %". */
export function formatPercent(fraction: number, locale?: string): string {
	return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(
		fraction
	);
}

/**
 * A list joined as the page's copy joins one: “62% Gravel, 30% Ground, and
 * 8% Unknown”. The words between the items are copy, in the English the page
 * declares itself written in (`src/app.html`), and not figures, so they do
 * not follow the reader's locale; the figures in each item do.
 */
export function formatList(items: readonly string[]): string {
	return new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(items);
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
	unit: 'meter' | 'kilometer' | 'minute' | 'hour' | 'celsius' | 'kilometer-per-hour',
	fractionDigits: number,
	locale: string | undefined
): string {
	const key = unit + String(fractionDigits);
	const cached = locale === undefined ? defaultUnits.get(key) : undefined;
	if (cached) return cached.format(value);
	const formatter = new Intl.NumberFormat(locale, {
		style: 'unit',
		unit,
		unitDisplay: 'short',
		maximumFractionDigits: fractionDigits
	});
	if (locale === undefined) defaultUnits.set(key, formatter);
	return formatter.format(value);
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
