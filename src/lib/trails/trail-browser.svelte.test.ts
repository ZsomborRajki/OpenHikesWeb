import { describe, it, expect } from 'vitest';
import { TrailBrowser } from './trail-browser.svelte.ts';
import { ALL_TRAILS } from './trail-filters.ts';
import type { Answer } from './trail-cell-library.ts';

const near = {
	center: { latitude: 0, longitude: 0 },
	bounds: { south: -0.1, west: -0.1, north: 0.1, east: 0.1 }
};
const closer = { ...near, bounds: { ...near.bounds, north: 0.05 } };
const far = { ...near, bounds: { ...near.bounds, north: 5 } };

describe('browsing trails', () => {
	it('asks on the first usable map and waits for a press after a move', async () => {
		const reads: AbortSignal[] = [];
		const first = Promise.withResolvers<Answer>();
		const browser = new TrailBrowser((_, signal) => {
			reads.push(signal);
			return reads.length === 1
				? first.promise
				: Promise.resolve({ status: 'partial', trails: [] });
		});
		await browser.search();
		browser.settle(far);
		expect(browser.tooWide).toBe(true);
		expect(reads).toHaveLength(0);
		browser.settle(near);
		expect(browser.status).toBe('looking');
		expect(browser.moved).toBe(false);
		browser.settle(closer);
		expect(browser.moved).toBe(true);
		browser.settle(undefined);
		expect(browser.moving).toBe(true);
		await browser.search();
		expect(reads).toHaveLength(1);
		browser.settle(closer);
		expect(browser.moving).toBe(false);
		await browser.search();
		expect(reads[0]?.aborted).toBe(true);
		first.resolve({ status: 'unavailable' });
		await first.promise;
		expect(browser.status).toBe('partial');
		expect(browser.trails).toEqual([]);
		expect(browser.moved).toBe(false);
	});
	it('refuses a polar view with too many cells before asking for any', async () => {
		const reads: AbortSignal[] = [];
		const browser = new TrailBrowser((_, signal) => {
			reads.push(signal);
			return Promise.resolve({ status: 'whole', trails: [] });
		});
		browser.settle({
			center: { latitude: 82.5, longitude: -62.35 },
			bounds: { south: 81.625, north: 83.375, west: -69.054, east: -55.646 }
		});
		expect(browser.tooWide).toBe(true);
		await browser.search();
		expect(reads).toHaveLength(0);
	});
	it('keeps a shared rectangle through pans, filter changes and retries', async () => {
		const reads: unknown[] = [];
		const answer = Promise.resolve<Answer>({ status: 'partial', trails: [] });
		const browser = new TrailBrowser((search) => {
			reads.push(search);
			return answer;
		});
		expect(browser.fragment).toBe('');
		expect(browser.count).toBe(0);
		await browser.retry();
		browser.restore(near, ALL_TRAILS);
		await answer;
		browser.settle(closer);
		browser.restore(near, { ...ALL_TRAILS, loops: true });
		expect(browser.filters.loops).toBe(true);
		expect(browser.fragment).toContain('&loops=1');
		expect(browser.count).toBe(0);
		expect(browser.hasTrails).toBe(false);
		expect(browser.moved).toBe(true);
		expect(reads).toHaveLength(1);
		await browser.retry();
		expect(reads).toEqual([reads[0], reads[0]]);
	});
	it('carries a completed search into a new screen and searches the panned area on demand', async () => {
		const reads: unknown[] = [];
		const answer = Promise.resolve<Answer>({ status: 'partial', trails: [] });
		const make = () =>
			new TrailBrowser((query) => {
				reads.push(query);
				return answer;
			});
		const first = make();
		first.restore(near, { ...ALL_TRAILS, loops: true });
		await answer;
		first.settle(closer);
		first.stop();
		const back = make();
		back.resume(first);
		expect(back.fragment).toBe(first.fragment);
		expect(back.status).toBe('partial');
		expect(back.moved).toBe(true);
		expect(reads).toHaveLength(1);
		await back.search();
		expect(reads).toHaveLength(2);
		expect(reads[1]).not.toEqual(reads[0]);
		expect(back.moved).toBe(false);
		back.stop();
		const pending = make();
		pending.settle(near);
		pending.stop();
		const again = make();
		again.resume(pending);
		await answer;
		expect(reads).toHaveLength(4);
		expect(again.status).toBe('partial');
	});
	it('recovers an unfinished opening search and drops the displaced answer', () => {
		const reads: AbortSignal[] = [];
		const browser = new TrailBrowser((_, signal) => {
			reads.push(signal);
			return Promise.resolve({ status: 'whole', trails: [] });
		});
		browser.settle(near);
		const back = browser.remember();
		browser.restore(closer, { ...ALL_TRAILS, loops: true });
		back();
		expect(reads.map((s) => s.aborted)).toEqual([true, true, false]);
		expect(browser.moved).toBe(false);
		expect(browser.filters).toEqual(ALL_TRAILS);
	});
	it('begins again at a new place without carrying over the displaced filters', () => {
		const reads: AbortSignal[] = [];
		const browser = new TrailBrowser((_, signal) => {
			reads.push(signal);
			return Promise.resolve({ status: 'whole', trails: [] });
		});
		browser.restore(near, { ...ALL_TRAILS, loops: true });
		browser.begin();
		expect(reads[0]?.aborted).toBe(true);
		expect(browser.filters).toEqual(ALL_TRAILS);
		expect(browser.fragment).toBe('');
		browser.settle(closer);
		expect(reads).toHaveLength(2);
		expect(browser.moved).toBe(false);
	});
	it('reports failure and stops a retry when leaving', async () => {
		const failed = Promise.reject<Answer>(new Error());
		const browser = new TrailBrowser(() => failed);
		browser.settle(near);
		await failed.catch(() => undefined);
		expect(browser.status).toBe('unavailable');
		expect(browser.trails).toEqual([]);
		const retry = browser.search();
		browser.stop();
		await retry;
		expect(browser.status).toBe('looking');
	});
});
