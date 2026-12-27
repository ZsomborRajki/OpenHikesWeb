import { chineseMonthExamples, chineseParts, type CalendarParts } from './chinese-calendar.ts';

type ReadDate = (date: Date) => CalendarParts;
export interface CalendarFormat {
	format(date: Date | number): string;
}

function shift(date: Date, days: number) {
	const copy = new Date(date);
	copy.setHours(12, 0, 0, 0);
	copy.setDate(copy.getDate() + days);
	return copy;
}

function nativeDay(date: Date, wanted: number, read: ReadDate) {
	for (let nearby = date, month = 0; month < 13; month++, nearby = shift(nearby, 31)) {
		const candidate = shift(nearby, wanted - read(nearby).day);
		if (read(candidate).day === wanted) return candidate;
	}
	return date;
}

function nativeMonth(read: ReadDate) {
	const samples = new Map<string, Date>();
	return (date: Date, target: CalendarParts) => {
		const middle = shift(date, 15 - target.day);
		if (read(middle).key === target.key) return middle;
		const known = samples.get(target.key);
		if (known) return known;
		for (const sample of chineseMonthExamples(target.key)) {
			if (read(sample).key !== target.key) continue;
			samples.set(target.key, sample);
			return sample;
		}
		return middle;
	};
}

// Leave the real weekday and wall clock in place. Intl localizes the
// corrected lunar fields using dates on which it supplies each field.
export function chineseFormats(read: ReadDate) {
	const monthSample = nativeMonth(read);
	return (format: Intl.DateTimeFormat): CalendarFormat => ({
		format(value) {
			const date = new Date(value);
			const target = chineseParts(date);
			if (!target) return format.format(date);
			const browser = read(date);
			const month = browser.key !== target.key ? monthSample(date, target) : null;
			const day = browser.day !== target.day ? nativeDay(date, target.day, read) : null;
			const year = browser.year !== target.year ? new Date(Number(target.year), 6, 1, 12) : null;
			if (!month && !day && !year) return format.format(date);
			const replacements = [
				...fields(format, month, ['month']),
				...fields(format, day, ['day']),
				...fields(format, year, ['year', 'relatedYear', 'yearName'])
			];
			return format
				.formatToParts(date)
				.map((part) => replacements.find(({ type }) => type === part.type)?.value ?? part.value)
				.join('');
		}
	});
}

function fields(format: Intl.DateTimeFormat, sample: Date | null, types: readonly string[]) {
	return sample ? format.formatToParts(sample).filter(({ type }) => types.includes(type)) : [];
}
