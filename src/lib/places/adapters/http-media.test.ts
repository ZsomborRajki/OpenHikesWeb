import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { article, photo } from '../photos/media.fixtures.ts';
import { HttpMedia } from './http-media.ts';

const signal = new AbortController().signal;
const empty = () => Response.json({ photos: [] });
const jpeg = () => new Response('JPEG', { headers: { 'content-type': 'image/jpeg' } });
type Send = (path: string, options: RequestInit) => Promise<Response>;
beforeEach(() => {
	vi.stubGlobal('navigator', { languages: ['hu-HU', 'invalid!', 'en'] });
	vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
});
afterEach(() => vi.unstubAllGlobals());

describe('Same-origin Wikimedia requests', () => {
	it('sends only square ids and language tags, and never saves image bytes', async () => {
		const send = vi
			.fn<Send>()
			.mockResolvedValueOnce(Response.json({ photos: [photo()] }))
			.mockResolvedValueOnce(Response.json({ article, photo: photo() }))
			.mockResolvedValueOnce(jpeg())
			.mockResolvedValueOnce(jpeg());
		const media = new HttpMedia(send, () => 1);
		expect(await media.photos(0, signal)).toEqual([photo()]);
		expect(send).toHaveBeenCalledWith(
			'/api/photos',
			expect.objectContaining({
				method: 'POST',
				credentials: 'omit',
				cache: 'no-store',
				referrerPolicy: 'no-referrer',
				redirect: 'error',
				body: '{"square":0}'
			})
		);
		expect((await media.place('Q42', signal)).article).toEqual(article);
		expect(send).toHaveBeenCalledWith(
			'/api/places/Q42',
			expect.objectContaining({ body: '{"languages":["hu-HU","en"]}' })
		);
		await media.image(photo().thumbnail, signal);
		await media.image(photo().thumbnail, signal);
		expect(send).toHaveBeenCalledTimes(4);
		expect(send).toHaveBeenLastCalledWith(
			photo().thumbnail,
			expect.objectContaining({ method: 'GET', redirect: 'error' })
		);
	});
	it('coalesces reads, canceling only when the last reader leaves, and expires successful descriptions', async () => {
		let now = 0;
		const send = vi.fn<Send>(() => Promise.resolve(empty()));
		const media = new HttpMedia(send, () => now);
		const controller = new AbortController();
		const a = media.photos(1, controller.signal);
		const b = media.photos(1, signal);
		controller.abort();
		await expect(a).rejects.toThrow();
		expect(await b).toEqual([]);
		await media.photos(1, signal);
		expect(send).toHaveBeenCalledTimes(1);
		now = 300001;
		await media.photos(1, signal);
		expect(send).toHaveBeenCalledTimes(2);
		for (let i = 2; i <= 65; i++) await media.photos(i, signal);
		await media.photos(1, signal);
		expect(send).toHaveBeenCalledTimes(67);
		const last = new AbortController();
		const read = media.photos(66, last.signal);
		last.abort();
		expect(send.mock.calls.at(-1)?.[1].signal?.aborted).toBe(true);
		await expect(read).rejects.toThrow();
	});
	it('holds two requests across photos and places and puts the viewer first', async () => {
		const pending = Promise.withResolvers<Response>();
		const send = vi
			.fn<Send>()
			.mockReturnValueOnce(pending.promise)
			.mockReturnValueOnce(pending.promise)
			.mockResolvedValueOnce(jpeg())
			.mockResolvedValueOnce(empty());
		const media = new HttpMedia(send, () => 0);
		const tasks = Promise.allSettled([
			media.photos(1, signal),
			media.place('Q1', signal),
			media.photos(2, signal),
			media.image(photo().image, signal)
		]);
		expect(send).toHaveBeenCalledTimes(2);
		pending.resolve(empty());
		await tasks;
		expect(send.mock.calls[2]?.[0]).toBe(photo().image);
		expect(send.mock.calls[3]?.[0]).toBe('/api/photos');
	});
	it.each([
		[429, '12', 12000],
		[503, 'Thu, 01 Jan 1970 00:00:20 GMT', 20000],
		[503, 'oops', 30000]
	] as const)(
		'respects %i and %s across queued calls, without retrying on its own',
		async (status, delay, wait) => {
			let now = 0;
			const send = vi
				.fn<Send>()
				.mockResolvedValueOnce(new Response(null, { status, headers: { 'retry-after': delay } }))
				.mockResolvedValueOnce(empty())
				.mockResolvedValueOnce(empty());
			const media = new HttpMedia(send, () => now);
			await Promise.allSettled([
				media.photos(0, signal),
				media.photos(1, signal),
				media.image(photo().image, signal)
			]);
			expect(media.wait()).toBe(wait);
			now = wait - 1;
			await expect(media.place('Q42', signal)).rejects.toThrow();
			now++;
			expect(send).toHaveBeenCalledTimes(2);
			expect(await media.photos(0, signal)).toEqual([]);
		}
	);
	it('preserves a partial article but never caches the missing image as empty', async () => {
		let now = 0;
		const send = vi
			.fn<Send>()
			.mockResolvedValueOnce(
				Response.json({ article, photo: null, photoIncomplete: true, retryAfterSeconds: 8 })
			)
			.mockResolvedValueOnce(Response.json({ article: null, photo: null }));
		const media = new HttpMedia(send, () => now);
		expect((await media.place('Q42', signal)).article).toEqual(article);
		expect(media.wait()).toBe(8000);
		now += 8000;
		expect((await media.place('Q42', signal)).article).toBeNull();
	});
	it('declines untrusted links and paths, unsuitable JPEGs and invalid lookups', async () => {
		const send = vi
			.fn<Send>()
			.mockResolvedValueOnce(
				Response.json({ photos: [{ ...photo(), thumbnail: 'https://example.org' }] })
			)
			.mockResolvedValueOnce(
				Response.json({ article: { ...article, url: 'javascript:bad' }, photo: null })
			)
			.mockResolvedValueOnce(
				Response.json({ article, photo: { ...photo(), licenseURL: 'https://example.org' } })
			)
			.mockResolvedValueOnce(new Response('bad'))
			.mockResolvedValueOnce(new Response(null, { status: 409 }))
			.mockResolvedValueOnce(new Response(null, { status: 400 }));
		const media = new HttpMedia(send, () => 0);
		await expect(media.image('//example.org', signal)).rejects.toThrow();
		await expect(media.photos(-1, signal)).rejects.toThrow();
		await expect(media.place('Q42/anything', signal)).rejects.toThrow();
		expect(send).not.toHaveBeenCalled();
		await expect(media.photos(1, signal)).rejects.toThrow();
		await expect(media.place('Q42', signal)).rejects.toThrow();
		await expect(media.place('Q42', signal)).rejects.toThrow();
		await expect(media.image(photo().image, signal)).rejects.toThrow();
		expect(await media.image(photo().image, signal)).toBe('changed');
		await expect(media.photos(1, signal)).rejects.toThrow();
	});
	it('accepts eligible credits and honors the browser’s request to save data', async () => {
		const photos = [
			{
				...photo(),
				license: 'Public domain',
				licenseURL: 'https://creativecommons.org/publicdomain/mark/1.0/'
			},
			{
				...photo(2),
				license: 'CC0',
				licenseURL: 'https://creativecommons.org/publicdomain/zero/1.0/'
			}
		];
		const media = new HttpMedia(
			() => Promise.resolve(Response.json({ photos })),
			() => 0
		);
		expect(await media.photos(1, signal)).toEqual(photos);
		vi.stubGlobal('navigator', { connection: { saveData: true } });
		await expect(media.photos(2, signal)).rejects.toThrow();
	});

	it('rejects both sizes of a changed revision across cards, queued images and cached areas', async () => {
		const pending = Promise.withResolvers<Response>();
		const send = vi
			.fn<Send>()
			.mockResolvedValueOnce(Response.json({ photos: [photo(), photo(2)] }))
			.mockResolvedValueOnce(Response.json({ article, photo: photo() }))
			.mockReturnValueOnce(pending.promise)
			.mockResolvedValueOnce(new Response(null, { status: 409 }))
			.mockResolvedValueOnce(jpeg());
		const media = new HttpMedia(send, () => 1);
		await media.photos(1, signal);
		await media.place('Q42', signal);
		const small = media.image(photo().thumbnail, signal);
		const callback = vi.fn();
		const stop = media.watch(photo().thumbnail, callback);
		const other = media.watch(photo().image, () => {
			callback();
		});
		expect(await media.image(photo().image, signal)).toBe('changed');
		expect(callback).toHaveBeenCalledTimes(2);
		stop();
		other();
		const late = media.watch(photo().image, callback);
		late();
		expect(callback).toHaveBeenCalledTimes(3);
		pending.resolve(jpeg());
		expect(await small).toBe('changed');
		expect(await media.image(photo().thumbnail, signal)).toBe('changed');
		expect(await media.photos(1, signal)).toEqual([photo(2)]);
		expect((await media.place('Q42', signal)).photo).toBeNull();
		expect(await media.image(photo(2).image, signal)).toBeInstanceOf(Blob);
	});
	it('expires descriptions after five minutes', async () => {
		vi.useFakeTimers();
		try {
			const send = vi.fn<Send>(() => Promise.resolve(empty()));
			const media = new HttpMedia(send, () => 1);
			await media.photos(1, signal);
			await vi.advanceTimersByTimeAsync(300000);
			await media.photos(1, signal);
			expect(send).toHaveBeenCalledTimes(2);
		} finally {
			vi.useRealTimers();
		}
	});
});
