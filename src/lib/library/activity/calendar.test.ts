import { describe, it, expect, vi } from 'vitest';
import { calendarFor, comparison } from './calendar.ts';
import { history, totals } from './totals.ts';

function entry(date: Date, distance: number) {
	return {
		id: String(distance),
		title: 'Walk',
		address: 'walk',
		start: date.getTime(),
		distance,
		climb: null,
		moving: 60,
		highest: null
	};
}
describe('LibraryTotals calendar', () => {
	it('cuts the comparison at the same local time on February 28 in a common year', () => {
		const now = new Date(2024, 1, 29, 14, 30, 22, 171);
		const data = comparison(calendarFor('fr'), now);
		expect(new Date(data.byNow)).toEqual(new Date(2023, 1, 28, 14, 30, 22, 171));
		expect(data.columns[4]?.current?.name).toBe('mai');
	});
	it('cuts at local year and month boundaries and keeps every day through DST', () => {
		const now = new Date(2026, 11, 31);
		const data = totals(
			[
				entry(new Date(2025, 11, 31, 23, 59, 59, 999), 500),
				entry(new Date(2026, 0), 300),
				entry(new Date(2026, 1), 400),
				entry(now, 301)
			],
			now,
			'en'
		);
		expect(data.last.distance).toBe(500);
		expect(data.thisYear.distance).toBe(1001);
		expect(data.current.map((month) => month.distance)).toEqual([
			300, 400, 0, 0, 0, 0, 0, 0, 0, 0, 0, 301
		]);
		for (const [i, month] of data.current.entries()) {
			expect(month.start).toBe(new Date(2026, i).getTime());
			expect(month.end).toBe(new Date(2026, i + 1).getTime());
		}
	});
	it('finds the previous year across the day Kiritimati skipped', () => {
		vi.stubEnv('TZ', 'Pacific/Kiritimati');
		try {
			const data = comparison(calendarFor('en'), new Date(1995, 0, 2, 12));
			expect(data.current[0]?.start).toBe(new Date(1995, 0, 1).getTime());
			expect(data.previous.at(-1)).toMatchObject({
				start: new Date(1994, 11, 1).getTime(),
				end: new Date(1995, 0, 1).getTime()
			});
			expect(new Date(data.byNow)).toEqual(new Date(1994, 0, 2, 12));
		} finally {
			vi.unstubAllEnvs();
		}
	});
	it('aligns the common Hebrew Adar with Adar II and keeps all thirteen months through Elul', () => {
		const locale = 'en-u-ca-hebrew';
		const now = new Date(2027, 8, 15);
		const data = totals([entry(now, 1000)], now, locale);
		expect(data.current).toHaveLength(13);
		expect(data.previous).toHaveLength(12);
		expect(data.columns[5]?.current?.name).toBe('Adar I');
		expect(data.columns[5]?.previous).toBeUndefined();
		expect(data.columns[6]?.current?.name).toBe('Adar II');
		expect(data.columns[6]?.previous?.name).toBe('Adar');
		expect(data.current.at(-1)).toMatchObject({ distance: 1000, name: 'Elul' });
		expect(
			new Date(comparison(calendarFor(locale), new Date(2027, 1, 20)).byNow).getFullYear()
		).toBe(2026);
	});
	it('writes the whole month and year together in the display language', () => {
		const now = new Date(2026, 1, 1);
		const data = comparison(calendarFor('ja'), now);
		expect(data.year).toBe('2026年');
		expect(data.current[1]?.period).toBe('2026年2月');
		expect(comparison(calendarFor('de-AT'), now).current[0]?.period).toBe('Jänner 2026');
	});
	it('gives Pagumen its own bar', () => {
		const now = new Date(2026, 8, 7);
		const data = totals([entry(now, 600)], now, 'en-u-ca-ethiopic');
		expect(data.columns).toHaveLength(13);
		expect(data.current[12]?.distance).toBe(600);
	});
	it('compares with the year before the era change while grouping the entire Japanese year', () => {
		const now = new Date(2019, 4, 2);
		const data = totals(
			[
				entry(new Date(2018, 5), 40),
				entry(new Date(2019, 0, 2), 10),
				entry(now, 20),
				entry(new Date(1989, 6), 9000)
			],
			now,
			'en-u-ca-japanese'
		);
		expect(data.thisYear.distance).toBe(30);
		expect(data.last.distance).toBe(40);
		expect(data.year).toContain('1');
		expect(data.lastYear).toContain('30');
	});
	it('uses Foundation’s 2027 Chinese New Year and anniversary cutoffs', () => {
		const locale = 'en-u-ca-chinese';
		const starts = new Date(2027, 1, 6);
		const now = new Date(2027, 1, 6, 12);
		const prior = new Date(2026, 1, 17, 12);
		const data = totals([entry(now, 10), entry(prior, 20)], now, locale);
		expect(data.current[0]?.start).toBe(starts.getTime());
		expect(data.year).toBe('44');
		expect(data.thisYear.distance).toBe(10);
		expect(data.lastByNow.distance).toBe(20);
		expect(new Date(data.byNow)).toEqual(prior);
		expect(new Date(comparison(calendarFor(locale), new Date(2028, 0, 26, 12)).byNow)).toEqual(now);
	});
	it('localizes a corrected Chinese history date and keeps its local clock through DST', () => {
		vi.stubEnv('TZ', 'America/New_York');
		try {
			const locale = 'zh-CN-u-ca-chinese';
			const newYear = new Date(2027, 1, 6, 17, 56);
			const lastDay = new Date(2027, 2, 7, 17, 56);
			const [month] = history([entry(newYear, 1), entry(lastDay, 2)], locale);
			expect(month?.start).toBe(new Date(2027, 1, 6).getTime());
			expect(month?.name).toContain('正月');
			expect(month?.rows.map((row) => row.date)).toEqual([
				expect.stringMatching(/正月三十.*17:56/u),
				expect.stringMatching(/正月初一.*17:56/u)
			]);
			expect(history([entry(newYear, 1)], 'de-u-ca-chinese')[0]?.rows[0]?.date).toMatch(
				/^01\.01.*17:56$/u
			);
			expect(new Date(comparison(calendarFor(locale), lastDay).byNow)).toEqual(
				new Date(2026, 2, 18, 17, 56)
			);
		} finally {
			vi.unstubAllEnvs();
		}
	});
	it('names a historical Chinese leap month even if Intl repeats another month', () => {
		const locale = 'zh-CN-u-ca-chinese';
		const leap = new Date(1987, 6, 26, 12);
		const [month] = history([entry(leap, 1)], locale);
		expect(month?.start).toBe(new Date(1987, 6, 26).getTime());
		expect(month?.name).toContain('闰六月');
		expect(month?.rows[0]?.date).toContain('闰六月初一');
	});
	it.each([1800, 2200])(
		'uses the browser’s Chinese calendar outside the reference in %i',
		(year) => {
			const locale = 'en-u-ca-chinese';
			const date = new Date(year, 2, 3, 10);
			const native = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
			expect(calendarFor(locale).stamp.format(date)).toBe(native.format(date));
		}
	);
	it('holds both sixth months of a Chinese leap year and distinguishes cycles', () => {
		const locale = 'en-u-ca-chinese';
		const now = new Date(2025, 7, 3);
		const data = totals([entry(new Date(2025, 6, 5), 100), entry(now, 900)], now, locale);
		expect(data.current).toHaveLength(13);
		expect(data.current.slice(5, 7).map((m) => m.distance)).toEqual([100, 900]);
		expect(new Set(data.columns.map((m) => m.key)).size).toBe(13);
		const next = comparison(calendarFor(locale), new Date(2026, 7, 3));
		expect(next.columns).toHaveLength(13);
		const cycle = totals(
			[
				entry(new Date(1984, 2), 9000),
				entry(new Date(2043, 2), 200),
				entry(new Date(2044, 2), 100)
			],
			new Date(2044, 2),
			locale
		);
		expect([cycle.year, cycle.lastYear]).toEqual(['1', '60']);
		expect(cycle.thisYear.distance).toBe(100);
		expect(cycle.last.distance).toBe(200);
		expect(cycle.current[0]?.start).toBe(new Date(2044, 0, 30).getTime());
	});
});
