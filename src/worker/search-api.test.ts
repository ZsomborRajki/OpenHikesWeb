import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { entry, statements, type Feature } from '../../scripts/name-index.ts';
import { route, type WorkerRuntime } from './router.ts';
import type { NameRow, NameDatabase } from './search-api.ts';
import {
	CountingLimiter,
	MemoryBucket,
	MemoryCache,
	sha256,
	cloudKitAnswering
} from './worker.fixtures.ts';

function worker(limit = 10) {
	const db = new DatabaseSync(':memory:');
	const queries: string[] = [];
	const database: NameDatabase = {
		prepare(sql) {
			queries.push(sql);
			return {
				bind(...values) {
					return {
						all() {
							const results = db.prepare(sql).all(...values) as unknown as NameRow[];
							return Promise.resolve({ results });
						}
					};
				}
			};
		}
	};
	const runtime = {
		bindings: {
			SEARCH_READS: new CountingLimiter(limit),
			NAMES: database,
			HIKE_LINKS: new MemoryBucket(),
			LINK_WRITES: new CountingLimiter(),
			LINK_READS: new CountingLimiter(),
			CLOUDKIT_CONTAINER: 'test',
			CLOUDKIT_ENVIRONMENT: 'development'
		},
		cache: new MemoryCache(),
		waitUntil: () => {
			throw new Error('unexpected cache write');
		},
		fetch: cloudKitAnswering(null),
		files: { fetch: () => Promise.reject(new Error('unexpected shell')) },
		digest: sha256,
		now: () => 1
	};
	return { db, runtime, queries };
}

function index(db: DatabaseSync, table: 'places' | 'trails', features: Feature[]) {
	const rows = features
		.map((f) => entry(f, table === 'trails'))
		.filter((r) => r !== null)
		.sort((a, b) => b.importance - a.importance);
	for (const sql of statements(
		table,
		rows.flatMap((row) => row.tuples)
	)) {
		expect(Buffer.byteLength(sql)).toBeLessThan(100000);
		db.exec(sql);
	}
}

function request(value: unknown, path = '', ip = '2001:db8::1') {
	return new Request('https://openhikes.app/api/search' + path, {
		method: 'POST',
		headers: { 'cf-connecting-ip': ip, 'content-type': 'application/json; charset=utf-8' },
		body: value === undefined ? null : JSON.stringify(value)
	});
}
const near = { latitude: 47.2, longitude: 12.9 };
function place(id: string, name: string, tags: Feature['tags'] = {}) {
	return { id, ...near, tags: { name, natural: 'peak', ...tags } };
}

describe('the name index', () => {
	it('returns canonical public names once per element for a single bounded area token', async () => {
		const { db, runtime, queries } = worker();
		index(db, 'places', [
			place('n1', 'Krimml', { place: 'village', alt_name: 'Kriml' }),
			{ ...place('n2', 'Elsewhere'), latitude: 48 }
		]);
		const response = await route(request({ square: 'q548x771' }, '/square'), runtime);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.json()).toEqual([{ name: 'Krimml', kind: 'village', ...near }]);
		for (const value of [
			null,
			{ square: 'q720x1' },
			{ square: 'q0x1440' },
			{ square: 'q0x0 OR a' },
			{ square: 'q0x0', near },
			{ square: ['q1x2'] }
		]) {
			expect((await route(request(value, '/square'), runtime)).status).toBe(400);
		}
		expect(queries).toHaveLength(1);
		expect(queries[0]).toContain('MATCH ? GROUP BY id LIMIT 4097');
		expect(runtime.fetch.asked).toEqual([]);
	});
	it('refuses overflow and charges the existing search budget', async () => {
		const { db, runtime } = worker(1);
		index(
			db,
			'places',
			Array.from({ length: 4097 }, (_, i) => place('n' + String(i + 1), 'Peak'))
		);
		const query = () => route(request({ square: 'q548x771' }, '/square'), runtime);
		expect((await query()).status).toBe(503);
		expect((await query()).status).toBe(429);
	});

	it('runs bound multilingual and multiword prefixes through the exported FTS5 schema', async () => {
		const { db, runtime, queries } = worker();
		index(db, 'places', [
			place('n1', 'Wien', {
				place: 'city',
				'name:hu': 'Bécs',
				'name:ja': 'ウィーン',
				'name:ru': 'Вена',
				'name:el': 'Βιέννη',
				official_name: 'Vienna'
			}),
			place('n2', 'Großglockner', { alt_name: 'Glöckner;Höchster Berg' }),
			place('w3', "L’Aiguille d'Or", { tourism: 'alpine_hut' }),
			place('w4', 'Lake', { natural: 'water', water: 'pond' })
		]);
		index(db, 'trails', [place('r42', 'Großglockner-Runde')]);
		for (const q of ['Becs', 'ウィ', 'ВеН', 'βιεν', 'Vienn']) {
			const answer = await route(request({ q }), runtime);
			expect(await answer.json()).toMatchObject({
				places: [{ name: 'Wien', kind: 'city' }],
				trails: []
			});
		}
		for (const q of ['GROSSGL', 'Grossglock', 'Großglockner']) {
			const answer = await route(request({ q, near }), runtime);
			expect(answer.headers.get('cache-control')).toBe('no-store');
			expect(await answer.json()).toEqual({
				places: [{ id: 'n2', name: 'Großglockner', kind: 'peak', ...near }],
				trails: [{ id: 'r42', relationId: 42, name: 'Großglockner-Runde', kind: 'trail', ...near }]
			});
		}
		expect(await (await route(request({ q: 'hochste be' }), runtime)).json()).toMatchObject({
			places: [{ id: 'n2' }]
		});
		expect(await (await route(request({ q: "d'Or Aig" }), runtime)).json()).toMatchObject({
			places: [{ id: 'w3', kind: 'hut' }]
		});
		expect(queries.join('')).not.toContain('GROSSGL');
		expect(runtime.fetch.asked).toEqual([]);
		expect(runtime.cache.stored.size).toBe(0);
	});

	it('bounds broad prefixes but finds a nearby hamlet across the date line ahead of distant cities', async () => {
		const { db, runtime } = worker();
		const cities = Array.from({ length: 2000 }, (_, i) =>
			place('n' + String(i), 'São João ' + String(i), { place: 'city' })
		);
		const local = { ...place('w5', 'São João', { place: 'hamlet' }), longitude: -179.99 };
		index(db, 'places', [...cities, local]);
		index(db, 'trails', []);
		const q = 'sa';
		const first = await route(request({ q }), runtime);
		expect(await first.json()).toMatchObject({
			places: cities.slice(0, 5).map((c) => ({ id: c.id }))
		});
		const second = await route(request({ q, near: { ...near, longitude: 180 } }), runtime);
		expect(await second.json()).toMatchObject({
			places: [{ id: 'w5' }, ...cities.slice(0, 4).map((c) => ({ id: c.id }))]
		});
	});

	it('keeps the most important alias and five nearby trails in separate lists', async () => {
		const { db, runtime } = worker();
		index(db, 'places', [
			place('n1', 'Roma', { place: 'city', 'name:fr': 'Rome', population: '2750000' }),
			place('n2', 'Rome', { place: 'hamlet' })
		]);
		const hikes = Array.from({ length: 7 }, (_, i) => ({
			...place('r' + String(i + 1), 'Rome loop'),
			longitude: near.longitude + i / 10
		}));
		index(db, 'trails', hikes.reverse());
		const answer = await route(request({ q: 'Rome', near }), runtime);
		expect(await answer.json()).toMatchObject({
			places: [{ id: 'n1' }, { id: 'n2' }],
			trails: [1, 2, 3, 4, 5].map((relationId) => ({ relationId }))
		});
		expect(
			(await route(request({ q: 'Rome', near: { latitude: -90, longitude: -180 } }), runtime))
				.status
		).toBe(200);
	});

	it('retrieves exact aliases independently of a crowded prefix and never joins names', async () => {
		const { db, runtime } = worker();
		const towns = Array.from({ length: 65 }, (_, i) => ({
			...place('n' + String(i), 'Vienna North ' + String(i), { place: 'town' }),
			latitude: 48.9,
			longitude: 13.9
		}));
		index(db, 'places', [
			...towns,
			place('w1', 'Vienna', { place: 'hamlet' }),
			place('w2', 'Wien', { place: 'hamlet', 'name:en': 'Vienna' }),
			place('w3', 'Mount Fara', { 'name:it': 'Lago Raka' }),
			place('w4', '', { 'name:de': 'Berlin' }),
			place('n500', 'Etna', { natural: 'volcano', int_name: 'Mount Etna' })
		]);
		index(db, 'trails', []);
		const lookup = async (q: string): Promise<unknown> =>
			(await route(request({ q, near }), runtime)).json();
		expect(await lookup('Vienna')).toMatchObject({
			places: [{ id: 'w2' }, { id: 'w1' }, ...towns.slice(0, 3).map((t) => ({ id: t.id }))]
		});
		expect(await lookup('Mount Et')).toMatchObject({
			places: [{ id: 'n500', name: 'Etna', kind: 'peak' }]
		});
		expect(await lookup('Fara Raka')).toEqual({ places: [], trails: [] });
		expect(await lookup('Berli')).toMatchObject({ places: [{ id: 'w4', name: 'Berlin' }] });
	});

	it('finds nearby trails across a quarter-degree boundary despite a crowded region', async () => {
		const { db, runtime } = worker();
		const far = Array.from({ length: 282 }, (_, i) => ({
			...place('r' + String(i + 1), 'Rundweg ' + String(i)),
			latitude: 48.9,
			longitude: 13.9
		}));
		index(db, 'places', []);
		index(db, 'trails', [
			...far,
			{
				...place('r17731348', 'Wanderweg 9a (Eschenauer Rundweg)'),
				latitude: 47.3105075,
				longitude: 13.011861
			}
		]);
		const answer = await route(
			request({ q: 'rundweg', near: { latitude: 47.3, longitude: 12.9 } }),
			runtime
		);
		expect(await answer.json()).toMatchObject({
			trails: [{ relationId: 17731348 }, ...far.slice(0, 4).map((t) => ({ id: t.id }))]
		});
	});

	it('refuses cross-origin and non-JSON lookups before reading or spending', async () => {
		const { runtime, queries } = worker(1);
		for (const [header, value, status] of [
			['origin', 'https://foreign.invalid', 403],
			['origin', 'null', 403],
			['content-type', 'text/plain', 415],
			['sec-fetch-site', 'cross-site', 403]
		] as const) {
			const ask = request({ q: 'Wien' });
			ask.headers.set(header, value);
			expect((await route(ask, runtime)).status).toBe(status);
			expect(ask.bodyUsed).toBe(false);
		}
		expect(queries).toEqual([]);
		expect(runtime.bindings.SEARCH_READS.taken.size).toBe(0);
	});

	it('treats SQL and MATCH operators as plain search words', async () => {
		const { db, runtime } = worker();
		index(db, 'places', [place('n1', 'Wien')]);
		index(db, 'trails', []);
		for (const q of [
			'Wien" OR *',
			'terms:Wien',
			'NEAR(Wien, 10)',
			"'; DROP TABLE places; --",
			'missing'
		]) {
			expect(await (await route(request({ q }), runtime)).json()).toEqual({
				places: [],
				trails: []
			});
		}
	});

	it('rejects invalid and unrounded requests before looking anything up', async () => {
		const { runtime, queries } = worker(30);
		for (const value of [
			undefined,
			null,
			{},
			'bad',
			{ q: 3 },
			{ q: '!?' },
			{ q: 'W' },
			{ q: 'a '.repeat(9) },
			{ q: 'a'.repeat(97) },
			{ q: 'a'.repeat(1024) },
			...[
				true,
				{},
				{ latitude: 'bad', longitude: 1 },
				{ ...near, latitude: 91 },
				{ ...near, latitude: 47.21 },
				{ ...near, longitude: 13.12 }
			].map((n) => ({ q: 'Wien', near: n }))
		]) {
			const answer = await route(request(value), runtime);
			expect(answer.status).toBe(400);
			expect(await answer.json()).toEqual({ problem: 'invalidSearch' });
		}
		const invalid = new Request('https://openhikes.app/api/search', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: '{'
		});
		expect((await route(invalid, runtime)).status).toBe(400);
		expect((await route(request({}, '/Wien'), runtime)).status).toBe(404);
		expect(
			(await route(new Request('https://openhikes.app/api/search?q=Wien'), runtime)).status
		).toBe(405);
		expect(queries).toEqual([]);
	});

	it('limits a network before D1, hides outages and disables only an unconfigured endpoint', async () => {
		const { runtime, queries } = worker(1);
		const first = await route(request({ q: 'Wien' }), runtime);
		expect(first.status).toBe(503);
		expect(await first.json()).toEqual({ problem: 'unavailable' });
		const next = await route(request({ q: 'Wien' }, '', '2001:db8::2'), runtime);
		expect(next.status).toBe(429);
		expect(next.headers.get('retry-after')).toBe('60');
		expect(queries).toHaveLength(1);
		expect(runtime.bindings.LINK_READS.taken.size).toBe(0);
		const bindings: WorkerRuntime['bindings'] = { ...runtime.bindings };
		const missing = { ...bindings };
		delete missing.NAMES;
		expect((await route(request({ q: 'Wien' }), { ...runtime, bindings: missing })).status).toBe(
			503
		);
		const unbudgeted = { ...bindings };
		delete unbudgeted.SEARCH_READS;
		expect((await route(request({ q: 'Wien' }), { ...runtime, bindings: unbudgeted })).status).toBe(
			503
		);
	});
});
