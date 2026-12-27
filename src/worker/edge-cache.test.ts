import { describe, expect, it } from 'vitest';
import { ApiTable, apiResponse, type Endpoint, type Runtime } from './api.ts';
import { edgeCache, isPictureType, type Picture } from './edge-cache.ts';
import { CountingLimiter, cloudKitAnswering, sha256 } from './worker.fixtures.ts';

const NAME = 'ab'.repeat(32);
const PICTURE: Picture = {
	mime: 'image/jpeg',
	bytes: new Uint8Array([255, 216, 0, 254, 255, 217]).buffer
};

function runtime() {
	const entries = new Map<string, Response>();
	const writes: Promise<unknown>[] = [];
	return {
		entries,
		writes,
		waitUntil: (promise: Promise<unknown>) => writes.push(promise),
		cache: {
			match: (key: Request) => Promise.resolve(entries.get(key.url)?.clone()),
			put(key: Request, response: Response) {
				entries.set(key.url, response);
				return Promise.resolve();
			}
		},
		fetch: cloudKitAnswering({}),
		digest: sha256,
		now: () => 123,
		bindings: { LOOKUPS: new CountingLimiter(1), IMAGES: new CountingLimiter(5) }
	};
}

function lookup(service: Runtime<{ LOOKUPS: CountingLimiter }>): Endpoint {
	return {
		limiter: service.bindings.LOOKUPS,
		async post(_, request) {
			const body = await request.text();
			return { status: 200, body: { matches: body === 'Munich' ? 1 : 0, at: service.now() } };
		}
	};
}

function images(service: Runtime<{ IMAGES: CountingLimiter }>): Endpoint {
	return {
		limiter: service.bindings.IMAGES,
		async read() {
			const cache = edgeCache(service, 'images', NAME);
			const cached = await cache.read();
			if (cached !== null && 'picture' in cached) return cached;
			const answer = { status: 200, picture: PICTURE } as const;
			cache.keep(answer, 90);
			return answer;
		}
	};
}

const services = new ApiTable().add('lookup', lookup).add('images', images);

describe('the edge cache and the APIs that share it', () => {
	it('limits a private POST before consuming its body and leaves the other binding available', async () => {
		const service = runtime();
		const table = services.bind(service);
		const url = 'https://openhikes.app/api/lookup';
		const ask = () => new Request(url, { method: 'POST', body: 'Munich' });
		const denied = await apiResponse(new Request(url), 'lookup', table);
		expect(denied.status).toBe(405);
		expect(denied.headers.get('allow')).toBe('POST');
		expect(await (await apiResponse(ask(), 'lookup', table)).json()).toEqual({
			matches: 1,
			at: 123
		});
		const again = ask();
		const limited = await apiResponse(again, 'lookup', table);
		expect(limited.status).toBe(429);
		expect(limited.headers.get('retry-after')).toBe('60');
		expect(again.bodyUsed).toBe(false);
		expect(service.bindings.IMAGES.taken.size).toBe(0);
		expect(service.entries.size).toBe(0);
	});

	it('serves a private search and named pictures under the same prefix', async () => {
		const service = runtime();
		const table = new ApiTable()
			.add('media', (runtime: Runtime<typeof service.bindings>) => ({
				...images(runtime),
				post: async (_, req) => ({ status: 200, body: { found: (await req.text()) === 'square' } })
			}))
			.bind(service);
		const url = 'https://openhikes.app/api/media';
		const search = await apiResponse(
			new Request(url, { method: 'POST', body: 'square' }),
			'media',
			table
		);
		expect(await search.json()).toEqual({ found: true });
		const get = await apiResponse(new Request(url + '/example/320'), 'media/example/320', table);
		expect(await get.arrayBuffer()).toEqual(PICTURE.bytes);
		const denied = await apiResponse(new Request(url, { method: 'DELETE' }), 'media', table);
		expect(denied.headers.get('allow')).toBe('GET, HEAD, POST');
		expect([...service.bindings.IMAGES.taken.values()]).toEqual([2]);
	});

	it('keeps bytes and media type at the edge and sends a body only on GET', async () => {
		const service = runtime();
		const table = services.bind(service);
		const url = 'https://openhikes.app/api/images/example';
		for (const method of ['GET', 'GET', 'HEAD']) {
			const result = await apiResponse(new Request(url, { method }), 'images/example', table);
			expect(result.headers.get('content-type')).toBe('image/jpeg');
			expect(result.headers.get('cache-control')).toBe('no-store');
			expect(result.headers.get('x-content-type-options')).toBe('nosniff');
			expect(await result.arrayBuffer()).toEqual(
				method === 'HEAD' ? new ArrayBuffer(0) : PICTURE.bytes
			);
			await Promise.all(service.writes);
		}
		expect(service.writes).toHaveLength(1);
		const key = 'https://images-cache.openhikes.app/' + NAME;
		expect([...service.entries.keys()]).toEqual([key]);
		expect(service.entries.get(key)?.headers.get('cache-control')).toBe('max-age=90');
	});

	it('ignores a cached active document or refusal', async () => {
		const service = runtime();
		const cache = edgeCache(service, 'images', NAME);
		const key = 'https://images-cache.openhikes.app/' + NAME;
		expect(isPictureType('image/png')).toBe(true);
		expect(isPictureType('image/webp')).toBe(true);
		service.entries.set(
			key,
			new Response('script', { headers: { 'content-type': 'image/svg+xml' } })
		);
		expect(await cache.read()).toBeNull();
		service.entries.set(key, new Response('busy', { status: 429 }));
		expect(await cache.read()).toBeNull();
	});

	it.each([
		['images', ''],
		['images', '.'],
		['images', '..'],
		['images', 'münchen'],
		['images', '47.7,12.8'],
		['images', 'a'.repeat(22)],
		['hike', NAME],
		['../x', NAME],
		['a?b', NAME],
		['user@host', NAME],
		['', NAME]
	])('rejects invalid keys for %s without naming the input', (namespace, name) => {
		const service = runtime();
		expect(() => edgeCache(service, namespace, name)).toThrow(/^Invalid edge cache key$/);
		expect(service.entries.size).toBe(0);
	});
});
