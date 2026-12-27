import { CountingLimiter } from '../../worker/worker.fixtures.ts';
import { sweep } from '../mirror/files.ts';
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { reader, center } from './reader.fixtures.ts';

describe('Community reader', () => {
	it('answers the synthetic requests exactly as in the golden files', async () => {
		const { send, post } = await reader();
		for (const [name, response] of [
			['detail', await send('hikes/old')],
			['near', await post('near', center)],
			['search', await post('search', { title: 'trail' })],
			['outlines', await post('outlines', { ids: ['old'] })],
			['photos', await post('photos', { listing: 'old' })]
		] as const) {
			expect(response.status).toBe(200);
			expect(response.headers.get('cache-control')).toContain('no-store');
			expect(await response.json()).toEqual(
				JSON.parse(readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url), 'utf8'))
			);
		}
	});
	it('rejects invalid coordinates, blank or excessive terms, author filters and malformed pages', async () => {
		const { post, cache } = await reader(false);
		for (const fields of [
			{ latitude: 91 },
			{ longitude: 181 },
			{ longitude: null },
			{ radiusMeters: 0 },
			{ radiusMeters: 100001 },
			{ limit: 0 },
			{ limit: 51 },
			{ limit: 1.5 },
			{ limit: null },
			{ cursor: '' },
			{ cursor: 'abc' },
			{ cursor: null },
			{ authorID: 'creator' }
		])
			expect((await post('near', { ...center, ...fields })).status).toBe(400);
		for (const title of [' ', '\0', 'x'.repeat(513), 'x '.repeat(33), null])
			expect((await post('search', { title })).status).toBe(400);
		for (const ids of [[null], Array.from({ length: 51 }, () => 'old'), 'old'])
			expect((await post('outlines', { ids })).status).toBe(400);
		for (const listing of ['osm:r/0', 'osm:r/01', 'osm:r/999999999999999999999', '\ud800'])
			expect((await post('photos', { listing })).status).toBe(400);
		expect(cache.size).toBe(0);
	});
	it('bounds untrusted JSON without accepting a URL query, storage path or a write', async () => {
		const { send, post } = await reader(false);
		expect((await send('near?latitude=0')).status).toBe(400);
		expect((await send('hikes/%zz')).status).toBe(400);
		expect((await send('hikes/key/route.json')).status).toBe(404);
		expect((await send('uploads/id', { method: 'PUT' })).status).toBe(405);
		expect((await send('../test')).status).toBe(404);
		expect((await send('search', { method: 'POST', body: '{}' })).status).toBe(400);
		expect((await post('uploads', {})).status).toBe(404);
		expect((await post('search', { title: 'x'.repeat(65536) })).status).toBe(400);
		expect((await post('search', null)).status).toBe(400);
	});
	it('limits a network before touching its query and gives retry times without diagnostics', async () => {
		const { edge, send } = await reader(false);
		edge.limiter = new CountingLimiter(1);
		const headers = { 'cf-connecting-ip': '2001:db8::1' };
		expect((await send('hikes/old', { headers })).status).toBe(404);
		const response = await send('near', {
			method: 'POST',
			headers: { 'cf-connecting-ip': '2001:db8::2' }
		});
		expect(response.status).toBe(429);
		expect(response.headers.get('retry-after')).toBe('60');
		edge.db = {
			prepare() {
				throw new Error('private');
			}
		};
		const failure = await send('hikes/old');
		expect(failure.status).toBe(503);
		expect(failure.headers.get('retry-after')).toBe('30');
		expect(await failure.text()).not.toContain('private');
	});
	it('omits expired records everywhere, including a web contribution with an expired parent', async () => {
		const { db, send, post } = await reader();
		db.exec(`INSERT INTO contributions(id,source,submission_id,hike_id,author_id,author_name,published_at,photos,generation)
 SELECT 'web-id','web','web-sub','old','id','Web',1,photos,printf('%032x',99) FROM contributions`);
		db.exec('UPDATE hikes SET verified_until=unixepoch()');
		expect((await send('hikes/old')).status).toBe(404);
		expect((await post('photos', { listing: 'old' })).status).toBe(404);
		expect(await (await post('near', center)).json()).toEqual({ items: [], next: null });
		expect(await (await post('search', { title: 'Test' })).json()).toEqual({
			items: [],
			next: null
		});
		expect(await (await post('outlines', { ids: ['old', 'missing'] })).json()).toEqual({
			items: []
		});
	});
	it('drops an answer withdrawn while signing the next page', async () => {
		const { db, post, edge } = await reader();
		edge.sign = () => {
			db.exec('DELETE FROM hikes');
			return Promise.resolve('signature');
		};
		expect((await post('photos', { listing: 'old', limit: 1 })).status).toBe(404);
	});
	it('admits only a valid share for this listing and recovers without a manual cache purge', async () => {
		const { send, edge, cache, objects } = await reader();
		const key = Array.from(objects.keys()).find((k) => k.endsWith('route.json')) ?? '';
		const original = objects.get(key) ?? new Uint8Array();
		const json = JSON.parse(new TextDecoder().decode(original)) as Record<string, unknown>;
		const invalid = [
			new Uint8Array([0xff]),
			new TextEncoder().encode('{}'),
			new TextEncoder().encode(JSON.stringify({ ...json, title: 'Unrelated' }))
		];
		for (const data of invalid) {
			objects.set(key, data);
			expect((await send('hikes/old')).status).toBe(503);
			expect(cache.has(key)).toBe(false);
		}
		objects.set(key, original);
		expect((await send('hikes/old')).status).toBe(200);
		for (const data of invalid) {
			cache.set(key, { data, expires: edge.now() + 45 });
			expect((await send('hikes/old')).status).toBe(200);
			expect(cache.get(key)?.data).toEqual(original);
		}
	});
	it('fails closed on an unreadable file and a late cache fill', async () => {
		const { send, edge, db, cache, objects, env } = await reader();
		const key = Array.from(objects.keys()).find((k) => k.endsWith('route.json')) ?? '';
		const original = objects.get(key) ?? new Uint8Array();
		objects.delete(key);
		expect((await send('hikes/old')).status).toBe(503);
		edge.read = async () => {
			db.exec('DELETE FROM hikes');
			await sweep(env);
			return original;
		};
		expect((await send('hikes/old')).status).toBe(404);
		expect(cache.size).toBe(0);
	});
});
