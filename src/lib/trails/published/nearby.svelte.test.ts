// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { flushSync } from 'svelte';
import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';
import { Blocks, watchBlocks } from './blocks.svelte.ts';
import { Nearby } from './nearby.svelte.ts';
import { TrailBrowser } from '../trail-browser.svelte.ts';
import { trailFacts } from '../curated-trail-facts.ts';
import { ALL_TRAILS } from '../trail-filters.ts';
import { sample } from './publication.fixtures.ts';
import { previewAddress, publicKey } from './publication.ts';

const row = sample.listing;
const center = { latitude: 45, longitude: 10 };
const route = [center, { latitude: 45.01, longitude: 10 }];
const box = { north: 45.1, south: 44.9, west: 9.9, east: 10.1 };
const area = { center, limit: 25, radiusMeters: 10000 };
const trail = {
	box,
	name: 'Trail',
	coordinate: center,
	lengthMeters: 1000,
	route,
	facts: trailFacts(new Map(), route)
};
const storage = {
	read: () => [],
	write: vi.fn(),
	watch: vi.fn()
};
function source() {
	const blocks = new Blocks(storage);
	return {
		blocks,
		find: vi.fn().mockResolvedValue({ items: [row], partial: false }),
		lines: vi.fn().mockResolvedValue([{ id: row.id, outline: route }]),
		detail: vi.fn(),
		photo: vi.fn(),
		more: vi.fn()
	};
}
describe('published hikes near the map', () => {
	it('keeps the active block watcher and nearby request across shallow changes', () => {
		const unwatch = vi.fn();
		const watch = vi.fn(() => unwatch);
		const reader = { ...source(), blocks: new Blocks({ ...storage, watch }) };
		const nearby = new Nearby(reader);
		let url = $state.raw(new URL('http://localhost/?community'));
		const close = $effect.root(() => {
			const preview = $derived(previewAddress(url));
			watchBlocks(() => (previewAddress(url) ? reader.blocks : undefined));
			$effect(() => (preview ? nearby.watch(area, ALL_TRAILS) : undefined));
		});
		try {
			flushSync();
			expect(watch).toHaveBeenCalledOnce();
			expect(reader.find).toHaveBeenCalledOnce();
			flushSync(() => {
				url = new URL('/?community#camera', url);
			});
			expect(watch).toHaveBeenCalledOnce();
			expect(unwatch).not.toHaveBeenCalled();
			expect(reader.find).toHaveBeenCalledOnce();
			flushSync(() => {
				url = new URL('/', url);
			});
			expect(unwatch).toHaveBeenCalledOnce();
			expect(reader.find).toHaveBeenCalledOnce();
		} finally {
			close();
		}
	});
	it('reserves the first slots, opens each line and pin and immediately gives blocked slots back', async () => {
		const reader = source();
		const trails = Array.from({ length: 28 }, (_, relationId) => ({ ...trail, relationId }));
		const browser = new TrailBrowser(() => Promise.resolve({ status: 'whole', trails }), reader);
		browser.settle({ center, bounds: box });
		const stop = browser.watchPublished();
		const nearby = browser.nearby;
		if (!nearby) throw new Error('missing');
		await vi.waitFor(() => expect(nearby.status).toBe('ready'));
		expect(browser.trails).toHaveLength(24);
		expect(nearby.rows).toEqual([row]);
		const open = vi.fn();
		const way = vi.fn();
		const map = nearby.map(
			en,
			{ ...EMPTY_MAP_CONTENT, interaction: { ...EMPTY_MAP_CONTENT.interaction, onLinePress: way } },
			open
		);
		expect(map.markers[0]?.label).toBe('Published hike: ' + row.title);
		expect(
			nearby.map({ ...en, publishedPin: '{title} (public)' }, EMPTY_MAP_CONTENT, open).markers[0]
				?.label
		).toBe(row.title + ' (public)');
		expect(map.lines).toHaveLength(1);
		map.markers[0]?.action?.open();
		const hit = { lineId: publicKey(row.id), coordinate: center, pieceIndex: 0, segmentIndex: 0 };
		map.interaction.onLinePress?.(hit, center);
		map.interaction.onLinePress?.({ ...hit, lineId: '42' }, center);
		expect(open.mock.calls).toEqual([[row.id], [row.id]]);
		expect(way).toHaveBeenCalledOnce();
		reader.blocks.change(row, true);
		// The stand-in does not persist writes. Exercise the same invalidation with a changed store.
		storage.read = vi.fn().mockReturnValue([row]);
		reader.blocks.reload();
		expect(nearby.map(en, EMPTY_MAP_CONTENT, open).markers).toEqual([]);
		expect(browser.trails).toHaveLength(25);
		storage.read = () => [];
		stop?.();
	});
	it('keeps pins after an outline failure, handles absent outlines and drops omitted IDs', async () => {
		const reader = source();
		const nearby = new Nearby(reader);
		reader.lines.mockRejectedValueOnce(new Error());
		nearby.watch(area, ALL_TRAILS);
		await vi.waitFor(() => expect(nearby.status).toBe('partial'));
		expect(nearby.rows).toHaveLength(1);
		reader.lines.mockResolvedValueOnce([{ id: row.id, outline: null }]);
		nearby.retry();
		nearby.watch(area, ALL_TRAILS);
		await vi.waitFor(() => expect(nearby.status).toBe('ready'));
		expect(nearby.map(en, EMPTY_MAP_CONTENT, vi.fn()).lines).toEqual([]);
		reader.lines.mockResolvedValueOnce([]);
		nearby.watch(area, ALL_TRAILS);
		await vi.waitFor(() => expect(nearby.status).toBe('ready'));
		expect(nearby.rows).toEqual([]);
	});
	it('respects filters and cancellation and reports a failed source independently', async () => {
		const reader = source();
		const nearby = new Nearby(reader);
		nearby.watch(area, { ...ALL_TRAILS, loops: true });
		expect(reader.find).not.toHaveBeenCalled();
		reader.find.mockImplementationOnce(
			(_: unknown, _n: number, allows: (value: typeof row) => boolean) => {
				expect(allows(row)).toBe(true);
				expect(allows({ ...row, distanceMeters: 500 })).toBe(false);
				expect(allows({ ...row, distanceMeters: 3000 })).toBe(false);
				return Promise.resolve({ items: [], partial: true });
			}
		);
		nearby.watch(area, { ...ALL_TRAILS, minimum: 1, maximum: 2 });
		await vi.waitFor(() => expect(nearby.status).toBe('partial'));
		nearby.watch(area, ALL_TRAILS)?.();
		reader.find.mockRejectedValueOnce(new Error());
		nearby.watch(area, ALL_TRAILS);
		await vi.waitFor(() => expect(nearby.status).toBe('failed'));
		expect(nearby.rows).toEqual([]);
	});
});
