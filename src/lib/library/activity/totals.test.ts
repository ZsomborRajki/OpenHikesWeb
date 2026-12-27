import { describe, it, expect, vi } from 'vitest';
import { Measurements, formatMovingTime } from '#lib/general/formatting.ts';
import { regionalUnits } from '#lib/general/units.ts';
import { UnitSettings } from '#lib/general/unit-settings.svelte.ts';
import { walk } from '../library.fixtures.ts';
import { split, checked } from '../records.ts';
import { editedHike, revertedHike } from '../route-change.ts';
import { outing } from './outing.ts';
import { nextChange, outings, history, totals } from './totals.ts';

const row = split(walk(), 'r', crypto.randomUUID()).summary;
const now = new Date(2026, 2, 12, 10);
function hike(
	id: string,
	date: Date,
	distance: number,
	climb: number | null = null,
	highest: number | null = null
) {
	return {
		...row,
		id,
		title: id,
		outing: { start: date.getTime(), distance, moving: 600, climb, highest }
	};
}
function report(rows: (typeof row)[]) {
	return totals(outings(rows, now.getTime()), now, 'en');
}

describe('LibraryTotals and LibraryHistory', () => {
	it('keeps the browser’s calendar boundaries when the display language changes', () => {
		const browser = 'en-US-u-ca-hebrew';
		let display = browser;
		const units = new UnitSettings(browser, () => display);
		const today = new Date(2026, 2, 15, 10);
		const rows = [hike('fall', new Date(2025, 10, 1, 10), 3000)];
		const entries = outings(rows, today.getTime());
		const original = totals(entries, today, units.calendarLocale);
		const months = history(entries, units.calendarLocale);
		expect(original.thisYear.distance).toBe(3000);
		display = 'de';
		const translated = totals(entries, today, units.calendarLocale);
		const translatedMonths = history(entries, units.calendarLocale);
		expect(new Intl.Locale(units.calendarLocale).language).toBe('de');
		expect(translated.thisYear).toEqual(original.thisYear);
		expect(translated.lastYear).toContain('5785');
		expect(translatedMonths[0]?.start).toBe(months[0]?.start);
		expect(translatedMonths[0]?.rows[0]?.date).not.toBe(months[0]?.rows[0]?.date);
		expect(nextChange(rows, today, units.calendarLocale)).toBe(nextChange(rows, today, browser));
	});
	it('uses Foundation tie rounding for the units actually shown', () => {
		expect(formatMovingTime(2.5, 'en')).toBe('2 sec');
		expect(formatMovingTime(3.5, 'en')).toBe('4 sec');
		expect(formatMovingTime(3599.5, 'en')).toBe('1 hr');
		expect(formatMovingTime(3630, 'en')).toBe('1 hr');
		expect(formatMovingTime(3690, 'en')).toBe('1 hr 2 min');
	});
	it('maps the Chinese leap sixth month to the following month a year earlier', () => {
		for (let day = 0; day < 29; day++) {
			const date = new Date(2025, 6, 25 + day, 10);
			const ago = totals([], date, 'en-u-ca-chinese').byNow;
			expect(new Date(ago)).toEqual(new Date(2024, 7, 4 + day, 10));
		}
	});
	it('follows Foundation through offset transitions on both dates in New York', () => {
		vi.stubEnv('TZ', 'America/New_York');
		try {
			const ago = (date: string) => new Date(totals([], new Date(date), 'en').byNow).toISOString();
			expect(ago('2026-11-02T06:30Z')).toBe('2025-11-02T06:30:00.000Z');
			expect(ago('2026-03-09T06:30Z')).toBe('2025-03-09T07:30:00.000Z');
			const prior = hike('then', new Date('2025-03-08T07:30Z'), 100);
			const autumn = hike('autumn', new Date('2025-11-01T05:30Z'), 200);
			const last = (time: string) =>
				totals(outings([prior, autumn], Date.parse(time)), new Date(time), 'en').lastByNow.distance;
			expect(last('2026-03-08T06:59:59Z')).toBe(0);
			expect(last('2026-03-08T07:00Z')).toBe(100);
			expect(last('2026-11-01T05:59:59Z')).toBe(300);
			expect(last('2026-11-01T06:00Z')).toBe(100);
			for (const date of [
				'2026-03-08T06:59:59Z',
				'2026-11-01T05:59:59Z',
				'2026-11-02T05:59:59Z',
				'2026-03-09T06:59:59Z'
			])
				expect(nextChange([prior], new Date(date), 'en')).toBe(1000);
		} finally {
			vi.unstubAllEnvs();
		}
	});
	it('counts only a forward absolute clock and never a Browse trail or a shared relative clock', () => {
		const line = walk();
		const a = { latitude: 45, longitude: 10, seconds: 10 };
		const b = { latitude: 45, longitude: 10 };
		for (const route of [
			[b, b],
			[a, b],
			[a, a],
			[a, { ...a, seconds: 9 }],
			[b, a]
		])
			expect(outing({ ...line, route })).toBeNull();
		expect(outing({ ...line, startsAt: null })).toBeNull();
		expect(outing({ ...line, startsAt: Number.MAX_VALUE })).toBeNull();
		expect(outing({ ...line, source: { kind: 'trail', relationId: 42 } })).toBeNull();
		expect(outings([{ ...row, outing: null }], now.getTime())).toEqual([]);
	});
	it('uses the first stamp and full duration when no movement is known, measuring missing distance', () => {
		const a = { latitude: 45, longitude: 10 };
		const line = {
			...walk(),
			route: [a, { ...a, seconds: 20.5 }, { ...a, seconds: 420.5 }, a],
			startsAt: 0,
			figures: { ...row.figures, distanceMeters: null }
		};
		expect(outing(line)).toEqual({
			start: 20500,
			distance: 0,
			moving: 400,
			climb: null,
			highest: null
		});
	});
	it('counts movement and unrounded heights without crossing pauses', () => {
		const point = { latitude: 45, longitude: 10 };
		const route = [
			{ ...point, seconds: 0, elevation: 0 },
			{ ...point, seconds: 10, elevation: 10.1 },
			{ ...point, seconds: 100, elevation: 600, startsSegment: true },
			{ ...point, seconds: 120, elevation: 611 }
		];
		expect(outing({ ...walk(), route })).toMatchObject({ moving: 30, climb: 21.1, highest: 611 });
	});
	it('can recover a recording’s clock, but a reversed file with no recording only counts after revert', () => {
		const hike = walk();
		const route = hike.route.map(({ latitude, longitude }) => ({ latitude, longitude }));
		const reversed = editedHike(hike, route, hike.figures, false);
		expect(outing(reversed)?.start).toBe(outing(hike)?.start);
		expect(outing(reversed)?.highest).toBeNull();
		const file = editedHike({ ...hike, recorded: false }, route, hike.figures, false);
		expect(outing(file)).toBeNull();
		expect(outing(revertedHike(file))).toEqual(outing(hike));
	});
	it('checks the saved clock and figures against the detail', () => {
		const { summary, detail } = split(walk(), 'r', crypto.randomUUID());
		expect(() => checked({ ...summary, outing: null }, detail)).toThrow('unreadable');
		for (const key of ['start', 'distance', 'climb', 'highest', 'moving'])
			expect(() =>
				checked({ ...summary, outing: { ...summary.outing, [key]: -0 } }, detail)
			).toThrow('unreadable');
	});
	it('includes this instant and the same instant last year, but nothing later in the comparison', () => {
		const ago = new Date(2025, 2, 12, 10);
		const result = report([
			hike('now', now, 4000),
			hike('then', ago, 6000),
			hike('after', new Date(ago.getTime() + 1), 3000),
			hike('future', new Date(now.getTime() + 1), 12000, 5000, 8000),
			hike('old', new Date(2022, 2), 500)
		]);
		expect(result.thisYear).toMatchObject({ distance: 4000, hikes: 1 });
		expect(result.lastByNow.distance).toBe(6000);
		expect(result.last.distance).toBe(9000);
		expect(result.all).toEqual({
			distance: 13500,
			hikes: 4,
			trails: 4,
			climb: 0,
			moving: 2400
		});
		expect(result.longest?.entry.title).toBe('then');
		expect(result.highest).toBeUndefined();
		expect(result.steepest).toBeUndefined();
	});
	it.each([
		[1000, 950, 'level'],
		[950, 1000, 'level'],
		[1000, 940, 'ahead'],
		[940, 1000, 'behind'],
		[1000, 0, 'ahead'],
		[0, 1000, 'behind']
	] as const)('compares %i with %i by this day, giving %s', (current, then, standing) => {
		const data = report([
			hike('now', now, current),
			hike('then', new Date(2025, 0), then),
			hike('later', new Date(2025, 6), 9000)
		]);
		expect(data.highlight).toEqual({ standing, current: current / 1000, previous: then / 1000 });
	});
	it('has no comparison before either year has begun walking or in a first year', () => {
		expect(report([hike('later', new Date(2025, 6), 9000)]).highlight).toBeNull();
		expect(report([hike('now', now, 300)]).highlight).toBeNull();
	});
	it('uses the first tie, negative heights and positive climb per meter from one kilometer', () => {
		const result = report([
			hike('first', now, 5000, 15, -60),
			hike('tie', now, 5000, 120, -100),
			hike('short', now, 999, 999, -20),
			hike('steep', now, 1000, 100, -50),
			hike('flat', now, 2000, 0)
		]);
		expect(result.longest?.entry.title).toBe('first');
		expect(result.highest?.entry.title).toBe('short');
		expect(result.steepest?.entry.title).toBe('steep');
		expect(result.current[2]?.distance).toBe(13999);
		expect(result.all.climb).toBe(1234);
	});
	it('groups by actual local month newest first, breaking ties by descending ID', () => {
		const entries = outings(
			[
				hike('earlier', new Date(2025, 11, 31, 23, 59), 200),
				hike('a', now, 300),
				hike('b', now, 400),
				hike('c', new Date(2026, 2), 400)
			],
			now.getTime()
		);
		const months = history(entries, 'de-DE');
		expect(months.map((m) => m.name)).toEqual(['März 2026', 'Dezember 2025']);
		expect(months.flatMap((m) => m.rows.map((r) => r.id))).toEqual(['b', 'a', 'c', 'earlier']);
		expect(months.flatMap((m) => m.rows)).toHaveLength(totals(entries, now, 'de').all.hikes);
	});
	it('refreshes for the next new start or anniversary, and by local midnight', () => {
		const soon = hike('soon', new Date(now.getTime() + 20000), 1500);
		const then = hike('then', new Date(2025, 2, 12, 10, 0, 12), 1200);
		expect(nextChange([soon, then], now, 'en')).toBe(12000);
		expect(nextChange([soon, { ...row, outing: null }], now, 'en')).toBe(20000);
		expect(nextChange([then], new Date(2026, 2, 12, 23, 59, 59), 'en')).toBe(1000);
	});
	it('leaves the year intact when there is nothing to show', () => {
		const data = report([]);
		expect(data.current.map((m) => m.distance)).toEqual(Array(12).fill(0));
		expect(data.all.hikes).toBe(0);
		expect(data.longest).toBeUndefined();
		expect(history([], 'en')).toEqual([]);
	});
	it.each(['en-US', 'en-GB', 'de-DE', 'en-LR', 'my-MM'])(
		'keeps zero in the chart’s long unit in %s',
		(locale) => {
			const units = regionalUnits(locale);
			const format = new Measurements(locale, units.road, units.temperature);
			expect(format.totalDistance(0)).toBe(format.filterBound(0));
			expect(format.totalDistance(5000)).toBe(format.roadDistance(5000));
		}
	);
});
