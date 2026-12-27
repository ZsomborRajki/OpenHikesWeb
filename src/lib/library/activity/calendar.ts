// LibraryTotalsCalendarTests: don't assume twelve months, a unique
// year number or even a unique month number. Intl supplies calendar
// fields but no date arithmetic. Walk backwards by local calendar days
// from the last day of a month, so DST never costs a day.
import { chineseParts, type CalendarParts } from './chinese-calendar.ts';
import { chineseFormats } from './chinese-format.ts';

interface Month {
	key: string;
	start: number;
	end: number;
	name: string;
	period: string;
	short: string;
	distance: number;
}

function shift(date: Date, days: number) {
	const copy = new Date(date);
	copy.setDate(copy.getDate() + days);
	copy.setHours(0, 0, 0, 0);
	return copy;
}

// The instant before a day boundary still belongs to the previous day
// when the local calendar skipped a date. Subtracting a date can land
// back on the same boundary in that case.
function previousLocalDay(boundary: Date) {
	return shift(new Date(boundary.getTime() - 1), 0);
}

function cycleYear(relatedYear: string, locale: string) {
	// Foundation's Chinese cycle starts at 1 in 1984, and again in 2044.
	return (((((Number(relatedYear) - 1984) % 60) + 60) % 60) + 1).toLocaleString(locale);
}

function yearLabel(calendar: string, locale: string) {
	const displayed = new Intl.DateTimeFormat(locale, { year: 'numeric' });
	if (calendar !== 'chinese' && calendar !== 'dangi') return (date: Date) => displayed.format(date);
	const year = new Intl.DateTimeFormat('en', { calendar, year: 'numeric' });
	return (date: Date) => {
		const fixed = calendar === 'chinese' ? chineseParts(date) : undefined;
		if (fixed) return cycleYear(fixed.year, locale);
		const fields = year.formatToParts(date);
		const related = fields.find((part) => ['relatedYear'].includes(part.type));
		return related ? cycleYear(related.value, locale) : displayed.format(date);
	};
}

function calendarFields(calendar: string) {
	// A Japanese era can change midyear. Group that calendar by
	// Gregorian intervals and keep Japanese display names.
	const fields = new Intl.DateTimeFormat('en', {
		calendar: calendar === 'japanese' ? 'gregory' : calendar,
		year: 'numeric',
		month: 'numeric',
		day: 'numeric'
	});
	return (date: Date): CalendarParts => {
		const items = fields.formatToParts(date);
		const year =
			items.find((item) => ['year', 'relatedYear', 'yearName'].includes(item.type))?.value ??
			date.getFullYear().toString();
		const month = items.find((item) => item.type === 'month')?.value ?? '';
		const day = Number(items.find((item) => item.type === 'day')?.value);
		const key = calendar === 'chinese' ? month.replace(/\s/gu, '') : month;
		return { year, day, key: key === 'Adar II' ? 'Adar' : key };
	};
}

function calendarFormats(
	locale: string,
	calendar: string,
	native: ReturnType<typeof calendarFields>
) {
	const corrected = calendar === 'chinese' ? chineseFormats(native) : null;
	function formatter(options: Intl.DateTimeFormatOptions) {
		const format = new Intl.DateTimeFormat(locale, options);
		return corrected ? corrected(format) : format;
	}
	return {
		monthName: formatter({ month: 'long' }),
		short: formatter({ month: 'narrow' }),
		historyName: formatter({ year: 'numeric', month: 'long' }),
		stamp: formatter({ dateStyle: 'medium', timeStyle: 'short' })
	};
}

export function calendarFor(locale: string) {
	const calendar = new Intl.DateTimeFormat(locale).resolvedOptions().calendar;
	const native = calendarFields(calendar);
	const { monthName, short, historyName, stamp } = calendarFormats(locale, calendar, native);
	const yearName = yearLabel(calendar, locale);
	const parts = (date: Date) =>
		(calendar === 'chinese' ? chineseParts(date) : undefined) ?? native(date);
	function monthStart(date: Date) {
		return shift(date, 1 - parts(date).day);
	}
	function yearStart(date: Date) {
		const year = parts(date).year;
		let start = monthStart(date);
		for (let prior = previousLocalDay(start); parts(prior).year === year;) {
			start = monthStart(prior);
			prior = previousLocalDay(start);
		}
		return start;
	}
	function months(start: Date, end: Date) {
		const result: Month[] = [];
		let after = end;
		while (after > start) {
			const last = previousLocalDay(after);
			const first = monthStart(last);
			const middle = (first.getTime() + after.getTime()) / 2;
			result.unshift({
				key: parts(last).key,
				start: first.getTime(),
				end: after.getTime(),
				name: monthName.format(middle),
				period: historyName.format(middle),
				short: short.format(middle),
				distance: 0
			});
			after = first;
		}
		return result;
	}
	return { parts, monthStart, yearStart, months, yearName, historyName, stamp };
}

type Calendar = ReturnType<typeof calendarFor>;

function previousDay(today: ReturnType<Calendar['parts']>, previous: Month[]) {
	// Foundation maps a leap month missing from the previous year
	// to the month that follows it. A common Adar takes both Adars.
	const fallback = today.key === 'Adar I' ? 'Adar' : String(parseInt(today.key, 10) + 1);
	const match =
		previous.find((m) => m.key === today.key) ?? previous.find((m) => m.key === fallback);
	if (!match) return null;
	const date = shift(new Date(match.start), today.day - 1);
	// Clamp February 29 to February 28.
	return date.getTime() >= match.end ? previousLocalDay(new Date(match.end)) : date;
}

function wallTime(day: Date, now: Date) {
	const time = new Date(day);
	const first = time.setHours(
		now.getHours(),
		now.getMinutes(),
		now.getSeconds(),
		now.getMilliseconds()
	);
	// Date chooses the first occurrence of a repeated hour. Calendar
	// subtracting a year chooses the second. Try the offset after the fold.
	const change = shift(time, 1).getTimezoneOffset() - time.getTimezoneOffset();
	if (change <= 0) return first;
	const later = new Date(first + change * 60000);
	return later.getTimezoneOffset() === time.getTimezoneOffset() + change ? later.getTime() : first;
}

// The anniversary can jump forward or backward when either year's
// wall clock changes. The two dates are fixed until local midnight.
function nextClockChange(now: Date, day: Date) {
	const cutoff = (time: Date) => wallTime(day, time);
	const start = now.getTime();
	const offset = now.getTimezoneOffset();
	const difference = cutoff(now) - start;
	let low = start;
	let high = new Date(now).setHours(24, 0, 0, 0);
	function changed(instant: number) {
		const time = new Date(instant);
		return time.getTimezoneOffset() !== offset || cutoff(time) - instant !== difference;
	}
	if (!changed(high - 1)) return high;
	while (high - low > 1) {
		const mid = low + Math.floor((high - low) / 2);
		if (changed(mid)) high = mid;
		else low = mid;
	}
	return high;
}

export function comparison(calendar: Calendar, now: Date) {
	const { yearStart, months, yearName, parts } = calendar;
	const start = yearStart(now);
	const before = yearStart(previousLocalDay(start));
	// Every supported calendar year has fewer than 400 days,
	// and two complete years always have more.
	const end = yearStart(shift(start, 400));
	const current = months(start, end);
	const previous = months(before, start);
	const day = previousDay(parts(now), previous);

	const longer = current.length >= previous.length ? current : previous;
	const columns = longer.map(({ key }) => ({
		key,
		current: current.find((m) => m.key === key),
		previous: previous.find((m) => m.key === key)
	}));
	return {
		year: yearName(now),
		lastYear: yearName(before),
		columns,
		current,
		previous,
		byNow: day ? wallTime(day, now) : start.getTime(),
		nextBoundary: day ? nextClockChange(now, day) : shift(now, 1).getTime()
	};
}
