import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, expect, it, vi } from 'vitest';
import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';
import { Gallery } from './gallery.svelte.ts';
import { photo } from './media.fixtures.ts';
import { trailPhotos } from './selection.ts';
import type { Media } from './media.ts';
const first = photo(1, 0, 0),
	second = photo(2, 0.001, 0),
	last = photo(3, 0.005, 0);
const route = trailPhotos([first, last]);
const image = new Blob(['preview']);

function build(overrides: Partial<Media> = {}) {
	const media: Media = {
		photos: vi.fn<Media['photos']>().mockResolvedValue([last, second, first]),
		image: vi.fn<Media['image']>().mockResolvedValue(image),
		watch: () => () => undefined,
		saveData: () => false,
		wait: () => 0,
		place: () => Promise.resolve({ article: null, photo: null }),
		...overrides
	};
	return new Gallery(media, () => () => undefined);
}

describe('A gallery', () => {
	it('shows each photo once in order, preserving the existing map and opening the same photo from a pin', async () => {
		const gallery = build();
		await gallery.search({ ...route, squares: [1, 2] });
		expect(gallery.pictures.map((p) => p.photo.id)).toEqual([1, 2, 3]);
		const p = gallery.pictures[0];
		if (!p) throw new Error();
		gallery.point(p);
		expect(gallery.marked).toBe(p);
		const map = gallery.withPins(en, EMPTY_MAP_CONTENT);
		const marker = map.markers[0];
		expect(marker?.action?.current).toBe(true);
		expect(marker?.glyph).toBe('1');
		marker?.action?.open();
		expect(gallery.current).toBe(p);
		gallery.show(p);
		expect(gallery.marked).toBe(p);
		const frame = { north: 1, south: 0, east: 361, west: 360 };
		const focused = gallery.withPins(en, { ...map, frame });
		expect(focused.markers[3]?.coordinate.longitude).toBe(360);
		expect(focused.focus?.north).toBeGreaterThan(0);
		gallery.point(p);
		gallery.remove(p, true);
		expect(gallery.marked).toBeUndefined();
		expect(gallery.current).toBeUndefined();
		expect(gallery.failed).toBe(true);
		gallery.clear();
		await gallery.retry();
		expect(gallery.pictures).toEqual([]);
	});
	it('skips changed files, keeps good answers and retries only missing thumbnails', async () => {
		const load = vi
			.fn<Media['image']>()
			.mockRejectedValueOnce(new Error())
			.mockResolvedValueOnce('changed')
			.mockResolvedValue(image);
		const gallery = build({ image: load });
		await gallery.search(route);
		expect(gallery.failed).toBe(true);
		expect(gallery.pictures).toHaveLength(1);
		await gallery.retry();
		expect(load).toHaveBeenCalledTimes(5);
		expect(gallery.failed).toBe(false);
		expect(gallery.pictures).toHaveLength(3);
	});
	it('distinguishes empty answers, failed lookups, and selection failures', async () => {
		const gallery = build({
			photos: vi
				.fn<Media['photos']>()
				.mockResolvedValueOnce([])
				.mockRejectedValueOnce(new Error())
				.mockResolvedValue([first])
		});
		await gallery.search(route);
		expect(gallery.failed).toBe(false);
		await gallery.retry();
		expect(gallery.failed).toBe(true);
		await gallery.search({
			...route,
			choose: () => {
				throw new Error();
			}
		});
		expect(gallery.failed).toBe(true);
	});
	it('drops stale lookups and image bytes and makes no requests to save data', async () => {
		const load = vi.fn<Media['image']>(() => {
			gallery.clear();
			return Promise.resolve(image);
		});
		const gallery: Gallery = build({ image: load });
		const reading = gallery.search(route);
		gallery.clear();
		await reading;
		expect(load).not.toHaveBeenCalled();
		await gallery.search(route);
		expect(gallery.pictures).toEqual([]);
		const photos = vi.fn<Media['photos']>();
		const saver = build({ photos, saveData: () => true });
		await saver.search(route);
		expect(photos).not.toHaveBeenCalled();
	});
});
