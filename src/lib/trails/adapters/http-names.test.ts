import { describe, it, expect, vi } from 'vitest';
import { httpNameSquare, httpNames } from './http-names.ts';

const signal = new AbortController().signal;
const near = { latitude: 47.634, longitude: 12.952 };
const peak = { ...near, id: 'n3', name: 'Hoch', kind: 'peak' };
const trail = { ...peak, id: 'r2', relationId: 2, kind: 'trail' };
const names = { places: [peak], trails: [trail] };

describe('the place and trail request', () => {
	it('posts one coarse square without a route or referrer and rejects invalid responses', async () => {
		const send = vi.fn(() => Promise.resolve(Response.json([peak])));
		await expect(httpNameSquare(send)('47.6,12.9', signal)).rejects.toThrow();
		expect(send).not.toHaveBeenCalled();
		expect(await httpNameSquare(send)('q548x771', signal)).toEqual([peak]);
		expect(send).toHaveBeenCalledWith(
			'/api/search/square',
			expect.objectContaining({
				body: '{"square":"q548x771"}',
				method: 'POST',
				credentials: 'omit',
				cache: 'no-store',
				redirect: 'error',
				referrerPolicy: 'no-referrer',
				signal
			})
		);
		for (const response of [
			new Response(null, { status: 503 }),
			Response.json([trail]),
			Response.json({})
		]) {
			await expect(
				httpNameSquare(() => Promise.resolve(response))('q548x771', signal)
			).rejects.toThrow();
		}
	});

	it('sends only the typed name and the rounded center without credentials, redirects or caching', async () => {
		const send = vi.fn(() => Promise.resolve(Response.json(names)));
		expect(await httpNames(send)('Hoch', near, signal)).toEqual(names);
		expect(send).toHaveBeenCalledWith(
			'/api/search',
			expect.objectContaining({
				body: JSON.stringify({ q: 'Hoch', near: { latitude: 47.6, longitude: 13 } }),
				method: 'POST',
				credentials: 'omit',
				cache: 'no-store',
				redirect: 'error',
				referrerPolicy: 'no-referrer'
			})
		);
	});
	it('leaves out the center during map movement and passes cancellation to fetch', async () => {
		const request = new AbortController();
		const read = httpNames((_, options) => {
			expect(options.body).toBe('{"q":"Hoch"}');
			request.abort();
			expect(options.signal?.aborted).toBe(true);
			return Promise.reject(new Error('aborted'));
		});
		expect(await read('Hoch', undefined, request.signal)).toBe('offline');
	});
	it.each([
		null,
		{},
		{ ...names, trails: [{ ...trail, id: 'w2' }] },
		{ ...names, trails: [{ ...trail, relationId: 3 }] },
		{ ...names, places: [{ ...peak, latitude: 86 }] },
		{ ...names, places: [{ ...peak, id: 'n0' }] },
		{ ...names, places: [{ ...peak, kind: 'trail' }] },
		{ ...names, places: [peak, peak] },
		{ ...names, places: [{ ...peak, longitude: '12' }] },
		{ ...names, places: [{ ...peak, name: '' }] },
		{
			...names,
			places: Array.from({ length: 6 }, (_, i) => ({ ...peak, id: 'n' + String(i + 1) }))
		}
	])('rejects unusable results %#', async (body) => {
		const read = httpNames(() => Promise.resolve(Response.json(body)));
		expect(await read('Hoch', near, signal)).toBe('unavailable');
	});
	it('distinguishes a rate limit from a service failure', async () => {
		const ask = (status: number) =>
			httpNames(() => Promise.resolve(new Response(null, { status })))('Hoch', near, signal);
		expect(await ask(429)).toBe('limited');
		expect(await ask(503)).toBe('unavailable');
	});
});
