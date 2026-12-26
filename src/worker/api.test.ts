import { describe, expect, it } from 'vitest';
import { WALK_TEXT } from '#lib/hikes/hike.fixtures.ts';
import { apiResponse, type Endpoint } from './api.ts';
import { route, type WorkerRuntime } from './router.ts';
import {
	CountingLimiter,
	MemoryBucket,
	MemoryCache,
	LINK_ID,
	LINK_KEY,
	SHELL,
	cloudKitAnswering,
	cloudKitRecord,
	sha256
} from './worker.fixtures.ts';

function worker(allowance = Infinity) {
	const writes: Promise<unknown>[] = [];
	const runtime = {
		cache: new MemoryCache(),
		waitUntil: (p: Promise<unknown>) => writes.push(p),
		writes,
		files: { fetch: () => Promise.resolve(new Response(SHELL)) },
		bindings: {
			HIKE_LINKS: new MemoryBucket(),
			LINK_WRITES: new CountingLimiter(),
			LINK_READS: new CountingLimiter(allowance),
			CLOUDKIT_CONTAINER: 'test',
			CLOUDKIT_ENVIRONMENT: 'development'
		},
		digest: sha256,
		fetch: cloudKitAnswering(cloudKitRecord()),
		now: () => 123
	};
	return runtime;
}

function request(path: string, method = 'GET', address = '2001:db8::1') {
	return new Request('https://openhikes.app' + path, {
		method,
		headers: { 'cf-connecting-ip': address }
	});
}

const PATH = '/api/hikes/' + LINK_ID;

describe('the Worker API table', () => {
	it('shares a read limit between the document, viewer and editor while keeping stops independent', async () => {
		const runtime = worker(1);
		const first = await route(request(PATH + '?near=private', 'HEAD'), runtime);
		expect(first.status).toBe(503);
		expect(await first.text()).toBe('');
		runtime.bindings.HIKE_LINKS.objects.set(LINK_ID, WALK_TEXT);
		for (const path of ['/' + LINK_ID, '/' + LINK_ID + '/edit']) {
			const page = await route(request(path), runtime);
			expect(await page.text()).toContain('<title>OpenHikes</title>');
		}
		const limited = await route(request(PATH, 'GET', '2001:db8::2'), runtime);
		expect(limited.status).toBe(429);
		expect(limited.headers.get('retry-after')).toBe('60');
		expect(limited.headers.get('cache-control')).toBe('no-store');
		expect(await limited.json()).toEqual({ problem: 'tooMany' });
		expect(runtime.bindings.LINK_READS.taken).toEqual(new Map([['2001:db8:0:0', 1]]));
		expect(runtime.writes).toEqual([]);
		const stop = request(PATH, 'DELETE');
		stop.headers.set('authorization', 'Bearer ' + LINK_KEY);
		expect((await route(stop, runtime)).status).toBe(204);
		expect(runtime.bindings.HIKE_LINKS.objects.get(LINK_ID)).toBe('');
	});

	it('can read an Android link without a CloudKit secret and never caches the missing secret', async () => {
		const runtime = worker();
		const unavailable = await route(request(PATH), runtime);
		expect(unavailable.status).toBe(503);
		expect(unavailable.headers.get('retry-after')).toBe('30');
		expect(runtime.writes).toEqual([]);
		runtime.bindings.HIKE_LINKS.objects.set(LINK_ID, WALK_TEXT);
		expect((await route(request(PATH), runtime)).status).toBe(200);
		expect(runtime.fetch.asked).toEqual([]);
	});

	it('still previews an iOS link when the bucket is offline and shares the cache with its API', async () => {
		const runtime = worker();
		runtime.bindings.HIKE_LINKS.isOutOfReach = true;
		const configured = {
			...runtime,
			bindings: { ...runtime.bindings, CLOUDKIT_API_TOKEN: 'stand-in' }
		};
		const preview = await route(request('/' + LINK_ID), configured);
		expect(await preview.text()).toContain('Thumsee Loop');
		await Promise.all(runtime.writes);
		const response = await route(request(PATH + '?q=private'), configured);
		expect(response.status).toBe(200);
		expect(runtime.fetch.asked).toHaveLength(1);
		expect([...runtime.cache.stored.keys()]).toEqual([
			'https://hike-cache.openhikes.app/' + LINK_ID
		]);
	});

	it('fails closed when the limiter cannot answer', async () => {
		const runtime = worker();
		const down: WorkerRuntime = {
			...runtime,
			bindings: {
				...runtime.bindings,
				LINK_READS: { limit: () => Promise.reject(new Error('down')) }
			}
		};
		runtime.bindings.HIKE_LINKS.objects.set(LINK_ID, WALK_TEXT);
		const answer = await route(request(PATH), down);
		expect(answer.status).toBe(503);
		expect(await answer.json()).toEqual({ problem: 'unavailable' });
		expect(runtime.writes).toEqual([]);
	});

	it.each(['/api/hikesX', '/api/constructor', '/api/', '/api/hikes//' + LINK_ID])(
		'never sends %s to the app shell',
		async (path) => {
			const answer = await route(request(path), worker());
			expect(answer.status).toBe(404);
			expect(await answer.json()).toEqual({ problem: 'notFound' });
		}
	);

	it('keeps endpoint budgets independent and passes along just the remaining path', async () => {
		const open = (limit: number) => {
			const limiter = new CountingLimiter(limit);
			return (): Endpoint => ({
				limiter,
				read: (path) => Promise.resolve({ status: 200, body: { path } })
			});
		};
		const table = new Map([
			['one', open(0)],
			['two', open(1)]
		]);
		const get = request('/api/one');
		expect((await apiResponse(get, 'one', table)).status).toBe(429);
		expect(await (await apiResponse(get, 'two/a/b', table)).json()).toEqual({ path: 'a/b' });
		const refused = await apiResponse(request('/api/two', 'PUT'), 'two', table);
		expect(refused.headers.get('allow')).toBe('GET, HEAD');
		expect(await refused.json()).toEqual({ problem: 'methodNotAllowed' });
	});

	it('keeps a failed service local and its error private', async () => {
		const table = new Map([
			[
				'one',
				() => {
					throw new Error('private');
				}
			]
		]);
		const result = await apiResponse(request('/api/one'), 'one', table);
		expect(result.status).toBe(503);
		expect(result.headers.get('retry-after')).toBe('30');
		expect(await result.json()).toEqual({ problem: 'unavailable' });
	});

	it('keeps serving on a cache outage without rejecting background work', async () => {
		const runtime = worker();
		runtime.bindings.HIKE_LINKS.objects.set(LINK_ID, WALK_TEXT);
		const down = {
			...runtime,
			cache: {
				match: () => Promise.reject(new Error('read')),
				put: () => Promise.reject(new Error('write'))
			}
		};
		expect((await route(request(PATH), down)).status).toBe(200);
		await Promise.all(runtime.writes);
	});
});
