import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, it, expect } from 'vitest';
import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';
import { PlaceBrowser } from './place-browser.svelte.ts';
import type { Found } from './place-library.ts';
import { KINDS } from './place-square.ts';
const search = { tiles: [], measure: () => null };
const place = {
	id: '0/1',
	name: 'Spring',
	longitude: 0,
	latitude: 0,
	kind: KINDS[3],
	box: { north: 0, south: 0, west: 0, east: 0 },
	tags: new Map<string, string>()
};
const result = {
	rows: Array.from({ length: 26 }, (_, i) => ({
		place: { ...place, id: String(i) },
		meters: i,
		off: i * 10
	})),
	partial: false
};
describe('places on a hike', () => {
	it.each([199, 200, 201, 500])(
		'preserves %i existing places while budgeting iOS additions',
		(count) => {
			const browser = new PlaceBrowser(() => Promise.resolve(result), count);
			browser.toggle(place);
			const existing = Array.from({ length: count }, () => ({
				name: 'Existing',
				kind: 'water',
				latitude: 0,
				longitude: 1,
				note: null
			}));
			expect(browser.waypoints(existing).slice(0, count)).toEqual(existing);
			expect(browser.waypoints(existing)).toHaveLength(Math.max(200, count));
			expect(browser.full).toBe(true);
		}
	);

	it('reserves named stops even if the name arrived after a choice', async () => {
		const browser = new PlaceBrowser(() => Promise.resolve(result), 0);
		await browser.search(search, true);
		browser.toggle(place);
		browser.reserve([{ latitude: 0, longitude: 0, kind: 'water', name: 'Spring', note: null }]);
		expect(browser.count).toBe(0);
		expect(browser.added).toEqual([]);
	});
	it('shows a page of pins and filters it in memory by kind and distance', async () => {
		const browser = new PlaceBrowser(() => Promise.resolve(result), 0);
		await browser.search(search, true);
		expect(browser.around).toBe(true);
		expect(browser.count).toBe(26);
		expect(browser.rows).toHaveLength(25);
		browser.page(1);
		browser.page(1);
		expect(browser.first).toBe(26);
		const pins = browser.withPins(en, EMPTY_MAP_CONTENT).markers;
		expect(pins).toHaveLength(1);
		pins[0]?.action?.open();
		expect(browser.card?.id).toBe('25');
		browser.open(null);
		expect(browser.card).toBeNull();
		browser.choose(['Spring'], 50);
		expect(browser.reach).toBe(50);
		expect(browser.kinds).toEqual(['Spring']);
		expect(browser.count).toBe(6);
		expect(browser.first).toBe(1);
		browser.choose([], 500);
		expect(browser.count).toBe(0);
	});
	it('keeps only explicit additions through new searches and honors the GPX limit', async () => {
		const browser = new PlaceBrowser(() => Promise.resolve(result), 199);
		browser.toggle(place);
		browser.toggle({ ...place, id: 'other' });
		expect(browser.full).toBe(true);
		await browser.search(search, false);
		expect(browser.added).toHaveLength(1);
		expect(browser.waypoints([])).toEqual([
			{ name: 'Spring', latitude: 0, longitude: 0, kind: 'water', note: null }
		]);
		browser.toggle(place);
		expect(browser.has(place)).toBe(false);
	});
	it('ignores a superseded request and distinguishes an empty area from failures', async () => {
		const first = Promise.withResolvers<Found>();
		const answers = [
			() => first.promise,
			() => Promise.resolve({ ...result, partial: true }),
			() => Promise.resolve({ rows: [], partial: true }),
			() => Promise.reject(new RangeError()),
			() => Promise.reject(new Error()),
			() => Promise.resolve({ rows: [], partial: false })
		];
		const browser = new PlaceBrowser(() => answers.shift()?.() ?? first.promise, 0);
		const started = browser.search(search, false);
		expect(browser.status).toBe('loading');
		await browser.search(search, true);
		first.resolve(result);
		await started;
		expect(browser.status).toBe('partial');
		expect(browser.count).toBe(26);
		for (const expected of ['unavailable', 'tooWide', 'unavailable', 'ready']) {
			await browser.search(search, false);
			expect(browser.status).toBe(expected);
		}
		await browser.search(null, false);
		expect(browser.status).toBe('tooWide');
	});
});
