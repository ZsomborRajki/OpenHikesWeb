import { documentDigest } from '#lib/hikes/link-id.ts';
import { lookUpStoredLink } from './link-store.ts';
import { describe, expect, it } from 'vitest';
import { WALK_TEXT } from '#lib/hikes/hike.fixtures.ts';
import type { Lookup } from './cloudkit-lookup.ts';
import { route, type RouterDependencies } from './router.ts';
import {
	CountingLimiter,
	LINK_ID,
	LINK_KEY,
	MemoryBucket,
	MemoryCache,
	sha256,
	SHELL
} from './worker.fixtures.ts';

const ID = 'thumseeWalkFixture0001';

/** The Worker with CloudKit answering `lookup`, and static files that say which path they were asked for. */
function workerAnswering(
	lookup: Lookup
): RouterDependencies & { lookups: string[]; served: string[] } {
	const lookups: string[] = [];
	const served: string[] = [];
	return {
		lookups,
		served,
		cache: new MemoryCache(),
		waitUntil: () => undefined,
		lookUp: (id) => {
			lookups.push(id);
			return Promise.resolve(lookup);
		},
		links: new MemoryBucket(),
		limiter: new CountingLimiter(),
		digest: sha256,
		files: {
			fetch: (request) => {
				const { pathname } = new URL(request.url);
				served.push(pathname);
				return Promise.resolve(new Response(pathname === '/' ? SHELL : `file ${pathname}`));
			}
		}
	};
}

const FOUND: Lookup = { found: true, text: WALK_TEXT };

function get(path: string, method = 'GET'): Request {
	return new Request(`https://openhikes.app${path}`, { method });
}

describe('the Worker’s routes', () => {
	it('answers the page’s request for a hike with its document, checked and written again', async () => {
		const worker = workerAnswering({
			found: true,
			text: JSON.stringify({ addedLater: true, ...(JSON.parse(WALK_TEXT) as object) })
		});

		const response = await route(get(`/api/hikes/${ID}`), worker);

		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
		const body = await response.text();
		expect(JSON.parse(body)).toMatchObject({ format: 'openhikes.share', title: 'Thumsee Loop' });
		expect(body).not.toContain('addedLater');
	});

	it.each<[string, Lookup, number, string]>([
		['nothing behind it', { found: false, problem: 'notFound' }, 404, '{"problem":"notFound"}'],
		[
			'an unreadable record',
			{ found: false, problem: 'unreadable' },
			502,
			'{"problem":"unreadable"}'
		],
		[
			'CloudKit unavailable',
			{ found: false, problem: 'unavailable', retryAfterSeconds: 42 },
			503,
			'{"problem":"unavailable"}'
		]
	])(
		'answers a request for a hike with %s as the page’s source reads it',
		async (_, lookup, status, body) => {
			const response = await route(get(`/api/hikes/${ID}`), workerAnswering(lookup));

			expect(response.status).toBe(status);
			expect(await response.text()).toBe(body);
		}
	);

	it.each<[string, Lookup]>([
		['a hike', FOUND],
		['nothing', { found: false, problem: 'notFound' }],
		['an unreadable record', { found: false, problem: 'unreadable' }]
	])(
		'lets no browser keep its answer of %s, so a stopped link lasts only as long as the edge keeps it',
		async (_, lookup) => {
			const response = await route(get(`/api/hikes/${ID}`), workerAnswering(lookup));

			expect(response.headers.get('cache-control')).toBe('no-store');
		}
	);

	it('sends a link with a slash after it to the link, which is where its noindex is', async () => {
		const worker = workerAnswering(FOUND);

		const response = await route(get(`/${ID}/?from=chat`), worker);

		expect(response.status).toBe(301);
		expect(response.headers.get('location')).toBe(`/${ID}?from=chat`);
		expect(worker.lookups).toEqual([]);
		expect(worker.served).toEqual([]);
	});

	it('asks to be asked again later, and keeps nothing, when CloudKit is unavailable', async () => {
		const response = await route(
			get(`/api/hikes/${ID}`),
			workerAnswering({ found: false, problem: 'unavailable', retryAfterSeconds: 42 })
		);

		expect(response.headers.get('retry-after')).toBe('42');
		expect(response.headers.get('cache-control')).toBe('no-store');
	});

	it('never asks CloudKit for an id that is no link', async () => {
		const worker = workerAnswering(FOUND);

		const response = await route(get('/api/hikes/6F9619FF-8B86-D011-B42D-00C04FC964FF'), worker);

		expect(response.status).toBe(404);
		expect(worker.lookups).toEqual([]);
	});

	it('takes no other method at the API', async () => {
		const response = await route(get(`/api/hikes/${ID}`, 'POST'), workerAnswering(FOUND));

		expect(response.status).toBe(405);
		expect(response.headers.get('allow')).toBe('GET, HEAD, PUT, DELETE');
	});

	it('reads fresh owner status after a takedown while ordinary viewers keep the cached document', async () => {
		const links = new MemoryBucket();
		const cache = new MemoryCache();
		const writes: Promise<unknown>[] = [];
		const worker = {
			...workerAnswering(FOUND),
			links,
			cache,
			waitUntil: (work: Promise<unknown>) => writes.push(work),
			lookUp: (id: string) => lookUpStoredLink(id, links)
		};
		const headers = { authorization: 'Bearer ' + LINK_KEY };
		const url = 'https://openhikes.app/api/hikes/' + LINK_ID;
		const status = () => route(new Request(url + '/status', { headers }), worker);
		const saved = await route(
			new Request(url, {
				method: 'PUT',
				body: WALK_TEXT,
				headers: {
					...headers,
					'content-length': String(new TextEncoder().encode(WALK_TEXT).length)
				}
			}),
			worker
		);
		expect(saved.status).toBe(201);
		const viewer = await route(new Request(url), worker);
		expect(viewer.status).toBe(200);
		const digest = await documentDigest(await viewer.text(), sha256);
		await Promise.all(writes);
		expect(cache.stored.size).toBe(1);
		expect(await (await status()).json()).toEqual({ linkId: LINK_ID, digest });
		links.objects.set(LINK_ID, '');
		const stopped = await status();
		expect(stopped.headers.get('cache-control')).toBe('no-store');
		expect(await stopped.json()).toEqual({ linkId: LINK_ID, digest: null });
		expect(links.objects.get(LINK_ID)).toBe('');
		expect((await route(new Request(url), worker)).status).toBe(200);
		expect(cache.stored.size).toBe(1);
	});
	it('checks the owner and read budget before consulting the link bucket alone', async () => {
		const links = new MemoryBucket();
		links.isOutOfReach = true;
		const worker = { ...workerAnswering(FOUND), links, limiter: new CountingLimiter(3) };
		const path = '/api/hikes/' + LINK_ID + '/status';
		const check = (key: string) => {
			const request = get(path);
			request.headers.set('authorization', 'Bearer ' + key);
			return route(request, worker);
		};
		expect((await route(get(path), worker)).status).toBe(403);
		expect((await check('0'.repeat(64))).status).toBe(403);
		expect((await check(LINK_KEY)).status).toBe(503);
		expect((await check(LINK_KEY)).status).toBe(429);
		expect(worker.lookups).toEqual([]);
	});
	it('saves a hike an app shares, and stops it', async () => {
		const worker = workerAnswering(FOUND);
		const headers = { authorization: `Bearer ${LINK_KEY}` };
		const url = `https://openhikes.app/api/hikes/${LINK_ID}`;

		const saved = await route(
			new Request(url, {
				method: 'PUT',
				body: WALK_TEXT,
				headers: { ...headers, 'content-length': String(WALK_TEXT.length) }
			}),
			worker
		);
		const stopped = await route(new Request(url, { method: 'DELETE', headers }), worker);

		expect(saved.status).toBe(201);
		expect(saved.headers.get('cache-control')).toBe('no-store');
		expect(stopped.status).toBe(204);
		expect(worker.lookups).toEqual([]);
	});

	it('says why it refused a write, and when to try again', async () => {
		const refused = await route(get(`/api/hikes/${ID}`, 'DELETE'), workerAnswering(FOUND));
		const tooMany = await route(
			new Request(`https://openhikes.app/api/hikes/${LINK_ID}`, {
				method: 'DELETE',
				headers: { authorization: `Bearer ${LINK_KEY}` }
			}),
			{ ...workerAnswering(FOUND), limiter: new CountingLimiter(0) }
		);

		expect(refused.status).toBe(403);
		expect(await refused.text()).toBe('{"problem":"forbidden"}');
		expect(refused.headers.get('retry-after')).toBeNull();
		expect(tooMany.status).toBe(429);
		expect(tooMany.headers.get('retry-after')).toBe('60');
	});

	it('serves a link’s page named for its hike, kept out of search', async () => {
		const response = await route(get(`/${ID}?utm=chat`), workerAnswering(FOUND));

		expect(response.status).toBe(200);
		expect(response.headers.get('x-robots-tag')).toBe('noindex');
		expect(response.headers.get('referrer-policy')).toBe('no-referrer');
		expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
		const page = await response.text();
		expect(page).toContain('<title>Thumsee Loop · OpenHikes</title>');
	});

	it('gives a messenger the link as the app hands it out, over https and without tracking', async () => {
		const response = await route(
			new Request(`http://openhikes.app/${ID}?fbclid=chat`),
			workerAnswering(FOUND)
		);

		const page = await response.text();
		expect(page).toContain(`<meta property="og:url" content="https://openhikes.app/${ID}">`);
		expect(page).toContain(
			'<meta property="og:image" content="https://openhikes.app/og-image.jpg">'
		);
	});

	it('serves a link’s editor named for its hike, with a preview of the hike it edits', async () => {
		const worker = workerAnswering(FOUND);

		const response = await route(get(`/${ID}/edit?from=chat`), worker);

		expect(response.status).toBe(200);
		expect(response.headers.get('x-robots-tag')).toBe('noindex');
		const page = await response.text();
		expect(page).toContain('<title>Thumsee Loop · OpenHikes</title>');
		expect(page).toContain(`<meta property="og:url" content="https://openhikes.app/${ID}/edit">`);
		expect(worker.lookups).toEqual([ID]);
		expect(worker.served).toEqual(['/']);
	});

	it('serves a link with nothing behind it as not found, with the site’s own preview', async () => {
		const response = await route(
			get(`/${ID}`),
			workerAnswering({ found: false, problem: 'notFound' })
		);

		expect(response.status).toBe(404);
		expect(await response.text()).toContain('<title>OpenHikes</title>');
	});

	it('serves a link whose hike cannot be had just now, for the page to say so', async () => {
		const response = await route(
			get(`/${ID}`),
			workerAnswering({ found: false, problem: 'unavailable', retryAfterSeconds: 5 })
		);

		expect(response.status).toBe(200);
		expect(await response.text()).toContain('<title>OpenHikes</title>');
	});

	it.each([['/'], ['/robots.txt'], ['/plan'], ['/edit'], ['/make'], [`/${ID}/more`], ['/x/edit']])(
		'hands %s to the static files',
		async (path) => {
			const worker = workerAnswering(FOUND);

			await route(get(path), worker);

			expect(worker.served).toEqual([path]);
			expect(worker.lookups).toEqual([]);
		}
	);

	// `wrangler.jsonc` serves the documents without the Worker; these are
	// what still reaches it, such as an address without its last slash,
	// which the static files send on to the page.
	it.each([
		['/privacy'],
		['/terms/'],
		['/de/support'],
		['/pt-BR/privacy/'],
		['/de/terms/x'],
		['/about']
	])(
		'takes %s for a document and never for a hike, and hands it to the static files',
		async (path) => {
			const worker = workerAnswering(FOUND);

			const response = await route(get(path), worker);

			expect(response.headers.get('x-robots-tag')).toBeNull();
			expect(worker.served).toEqual([path]);
			expect(worker.lookups).toEqual([]);
		}
	);

	it('hands anything but a read of a link to the static files', async () => {
		const worker = workerAnswering(FOUND);

		await route(get(`/${ID}`, 'POST'), worker);

		expect(worker.lookups).toEqual([]);
		expect(worker.served).toEqual([`/${ID}`]);
	});
});
