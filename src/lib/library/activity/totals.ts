// LibraryTotals and LibraryHistory share one set of outings. The web
// never follows a saved trail, so every outing here has a hike of its own.
import type { Summary } from '../hike-library.ts';
import { calendarFor, comparison } from './calendar.ts';

type Entry = NonNullable<Summary['outing']> & Pick<Summary, 'address' | 'title' | 'id'>;
export function outings(rows: readonly Summary[], asOf: number) {
	return rows.flatMap(({ outing, id, title, address }) =>
		outing && outing.start <= asOf ? [{ ...outing, id, title, address }] : []
	);
}

// Wake at the next local midnight or an actual change to a running
// comparison, even if a future-dated track begins while the page is open.
export function nextChange(rows: readonly Summary[], now: Date, locale: string) {
	const today = now.getTime();

	const { byNow, nextBoundary } = comparison(calendarFor(locale), now);
	let next = nextBoundary;
	for (const { outing } of rows) {
		if (!outing) continue;
		if (outing.start > today) next = Math.min(next, outing.start);
		else if (outing.start > byNow) next = Math.min(next, today + (outing.start - byNow));
	}
	return Math.ceil(next - today);
}

export function history(entries: Entry[], locale: string) {
	const { monthStart, historyName, stamp } = calendarFor(locale);
	const months = new Map<
		number,
		{ start: number; name: string; rows: (Entry & { date: string })[] }
	>();
	const newest = entries.toSorted((a, b) => b.start - a.start || (a.id > b.id ? -1 : 1));
	for (const entry of newest) {
		const date = new Date(Math.floor(entry.start));
		const start = monthStart(date).getTime();
		const month = months.get(start) ?? { start, name: historyName.format(start), rows: [] };
		month.rows.push({ ...entry, date: stamp.format(date) });
		months.set(start, month);
	}
	return [...months.values()];
}

function sum(entries: Entry[]) {
	let distance = 0,
		climb = 0,
		moving = 0;
	const trails = new Set<string>();
	for (const entry of entries) {
		distance += entry.distance;
		moving += entry.moving;
		climb += entry.climb ?? 0;

		trails.add(entry.id);
	}
	return { distance, climb, moving, hikes: entries.length, trails: trails.size };
}

function best(entries: Entry[], score: (entry: Entry) => number | null) {
	let winner: { entry: Entry; value: number } | undefined;
	for (const entry of entries) {
		const value = score(entry);
		if (value !== null && (!winner || value > winner.value)) winner = { entry, value };
	}
	return winner;
}

function inMonths(entries: Entry[], months: ReturnType<typeof comparison>['current']) {
	return entries.filter((entry) => {
		const month = months.find((m) => entry.start >= m.start && entry.start < m.end);
		if (!month) return false;
		month.distance += entry.distance;
		return true;
	});
}

// TotalsDistanceHighlight calls a difference of up to a twentieth level.
function highlight(current: number, then: number) {
	const longer = Math.max(current, then);
	if (!longer) return null;
	const standing =
		Math.abs(current - then) <= longer * 0.05 ? 'level' : current > then ? 'ahead' : 'behind';
	return { standing, current: current / longer, previous: then / longer };
}

// LibraryTotals.steepestMinimumMeters keeps short driveways out.
const minimum = 1000;
export function totals(entries: Entry[], now: Date, locale: string) {
	const period = comparison(calendarFor(locale), now);
	const current = inMonths(entries, period.current);
	const previous = inMonths(entries, period.previous);
	const thisYear = sum(current);
	const lastByNow = sum(previous.filter((entry) => entry.start <= period.byNow));
	return {
		...period,
		highlight: previous.length ? highlight(thisYear.distance, lastByNow.distance) : null,
		thisYear,
		last: sum(previous),
		lastByNow,
		all: sum(entries),
		longest: best(entries, (e) => e.distance),
		highest: best(entries, (e) => e.highest),
		steepest: best(entries, (e) =>
			e.distance >= minimum && e.climb !== null && e.climb > 0 ? e.climb / e.distance : null
		)
	};
}

export type Totals = ReturnType<typeof totals>;
