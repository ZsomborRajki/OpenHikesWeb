import { documentDigest } from '#lib/hikes/link-id.ts';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, vi } from 'vitest';
import { WALK_TEXT } from '#lib/hikes/hike.fixtures.ts';
import { walk, value } from '../library.fixtures.ts';
import { transfer, type TransferInput } from '../backup/backup.ts';
import { IndexedDBHikeLibrary } from './indexed-db-hike-library.ts';
import { readRequest, transact } from './library-database.ts';
import { idFor, allLinks } from './link-records.ts';
import { linkCode } from './link-code.ts';

function answer(status: number) {
	return Promise.resolve(new Response(null, { status }));
}
function browser(
	factory = new IDBFactory(),
	send = (url: string, init: RequestInit) => answer(init.method === 'PUT' && url ? 201 : 204)
) {
	return new IndexedDBHikeLibrary(
		() => factory,
		() => Promise.resolve(false),
		undefined,
		send
	);
}
async function live(id: string) {
	const digest = await documentDigest(WALK_TEXT, (bytes) => crypto.subtle.digest('SHA-256', bytes));
	return Response.json({ linkId: id, digest });
}
const passphrase = 'test-only phrase';
function run(
	store: IndexedDBHikeLibrary,
	input: TransferInput,
	phrase = passphrase,
	limit = 384 * 1024 * 1024
) {
	return transfer(
		store,
		input,
		() => {
			throw new Error('Stored ZIP');
		},
		() => crypto.randomUUID(),
		{ passphrase: phrase, limit }
	);
}
describe('Sharing from My Hikes', () => {
	it('durably reserves the private key before sending only the public copy and draws the code locally', async () => {
		const factory = new IDBFactory();
		const store = browser(factory, async (url, init) => {
			const [row] = await transact(factory, 'readonly', allLinks);
			expect(row?.state).toBe('pending');
			expect(url).toBe('/api/hikes/' + (await idFor(row?.key ?? '')));
			expect(new Headers(init.headers).get('authorization') === 'Bearer ' + String(row?.key)).toBe(
				true
			);
			expect(init).toMatchObject({
				redirect: 'error',
				mode: 'same-origin',
				credentials: 'omit',
				body: WALK_TEXT
			});
			return answer(200);
		});
		const version = value(await store.save(walk(), null));
		const id = value(await store.sharing.publish(version, WALK_TEXT));
		expect(linkCode('https://openhikes.app/' + id)).toMatch(/^data:image\/gif;base64,/);
		const reopened = browser(factory);
		expect(value(await reopened.sharing.links(version.id))).toEqual([{ id, state: 'published' }]);
		expect((await reopened.sharing.stop('other', id)).ok).toBe(false);
		value(await reopened.sharing.stop(version.id, id));
		expect(value(await store.sharing.links(version.id))).toEqual([]);
	});
	it('refuses stale publications and stale batch deletions before any writes', async () => {
		const send = vi.fn(() => answer(201));
		const store = browser(new IDBFactory(), send);
		const initial = value(await store.save(walk(), null));
		const id = value(await store.sharing.publish(initial, WALK_TEXT));
		value(await store.save({ ...walk(), title: 'Changed' }, initial.revision));
		expect(await store.sharing.confirm(initial, id)).toEqual({ ok: false, problem: 'conflict' });
		expect(await store.sharing.publish(initial, WALK_TEXT)).toEqual({
			ok: false,
			problem: 'conflict'
		});
		expect(await store.removeMany([initial])).toEqual({ ok: false, problem: 'conflict' });
		expect(send).toHaveBeenCalledOnce();
	});
	it('does not promote a delayed PUT after a second tab completes deletion', async () => {
		const factory = new IDBFactory();
		const sent = Promise.withResolvers<undefined>();
		const pending = Promise.withResolvers<Response>();
		const first = browser(factory, () => {
			sent.resolve(undefined);
			return pending.promise;
		});
		const row = value(await first.save(walk(), null));
		const publish = first.sharing.publish(row, WALK_TEXT);
		await sent.promise;
		const second = browser(factory);
		const removed = value(await second.removeMany([row]));
		pending.resolve(new Response(null, { status: 201 }));
		expect(await publish).toEqual({ ok: false, problem: 'conflict' });
		value(await second.restore(removed));
		expect(value(await first.sharing.links(row.id))).toEqual([]);
	});
	it('blocks another tab from adding a link during withdrawal', async () => {
		const factory = new IDBFactory();
		const other = browser(factory);
		const row = value(await other.save(walk(), null));
		value(await other.sharing.publish(row, WALK_TEXT));
		const first = browser(factory, async () => {
			expect(await other.sharing.publish(row, WALK_TEXT)).toEqual({
				ok: false,
				problem: 'withdrawal'
			});
			return answer(204);
		});
		expect(value(await first.removeMany([row]))).toHaveLength(1);
		expect(value(await other.sharing.links(row.id))).toHaveLength(0);
	});
	it('keeps ambiguous keys across interrupted bulk deletion and retries only outstanding withdrawals', async () => {
		const factory = new IDBFactory();
		const send = vi
			.fn()
			.mockRejectedValueOnce(new Error('Offline'))
			.mockResolvedValueOnce(await answer(201))
			.mockResolvedValueOnce(await answer(204))
			.mockResolvedValueOnce(await answer(429));
		const first = browser(factory, send);
		const a = value(await first.save(walk(), null));
		const b = value(await first.save(walk('two'), null));
		expect(await first.sharing.publish(a, WALK_TEXT)).toEqual({ ok: false, problem: 'withdrawal' });
		value(await first.sharing.publish(b, WALK_TEXT));
		expect(await first.removeMany([a, b])).toEqual({ ok: false, problem: 'withdrawal' });
		expect(value(await first.list())).toHaveLength(2);
		const retry = vi.fn(() => answer(204));
		const next = browser(factory, retry);
		const states = [
			...value(await next.sharing.links(a.id)),
			...value(await next.sharing.links(b.id))
		];
		expect(states.map((r) => r.state)).toEqual(['stopping']);
		expect(value(await next.removeMany([a, b]))).toHaveLength(2);
		expect(retry).toHaveBeenCalledOnce();
	});
	it.each(['missing', 'invalid', 'wrong key', 'receipt'])(
		'fails closed with a %s record',
		async (fault) => {
			const factory = new IDBFactory();
			const store = browser(factory);
			const row = value(await store.save(walk(), null));
			const id = value(await store.sharing.publish(row, WALK_TEXT));
			await transact(factory, 'readwrite', async (tx) => {
				const [key] = await allLinks(tx);
				const table = tx.objectStore('withdrawals');
				if (fault === 'missing') table.delete(id);
				else if (fault === 'receipt') tx.objectStore('settings').clear();
				else table.put({ ...key, key: fault === 'invalid' ? '' : '0'.repeat(64) });
			});
			expect(await store.removeMany([row])).toEqual({ ok: false, problem: 'unreadable' });
			expect(value(await store.list())).toHaveLength(1);
		}
	);
	it('protects just the selected keys and restores them even when a newer local hike wins', async () => {
		const factory = new IDBFactory();
		const store = browser(factory);
		const a = value(await store.save(walk(), null));
		const b = value(await store.save(walk('other'), null));
		const first = value(await store.sharing.publish(a, WALK_TEXT));
		const edited = value(await store.save({ ...walk(), title: 'New name' }, a.revision));
		const second = value(
			await store.sharing.publish(edited, WALK_TEXT.replace('Thumsee Loop', 'New name'))
		);
		expect(first).not.toEqual(second);
		expect((await run(store, [b], '')).status).toBe('download');
		expect(await run(store, null, '')).toEqual({ status: 'failed', problem: 'passphrase' });
		const file = await run(store, [edited]);
		if (file.status !== 'download') throw new Error('Expected backup');
		const raw = await file.contents.text();
		for (const { key } of await transact(factory, 'readonly', allLinks))
			expect(raw.includes(key)).toBe(false);
		expect(raw.includes(passphrase)).toBe(false);
		const other = browser();
		expect(await run(other, file.contents, 'wrong passphrase')).toEqual({
			status: 'failed',
			problem: 'passphrase'
		});
		expect(value(await other.list())).toHaveLength(0);
		expect(await run(other, file.contents)).toMatchObject({ status: 'restored', added: 1 });
		expect(value(await other.sharing.links(edited.id)).map((r) => r.state)).toEqual([
			'restored',
			'restored'
		]);
		expect(await run(other, file.contents)).toMatchObject({ status: 'restored', added: 0 });
		value(await other.sharing.stop(edited.id, first));
		expect(value(await other.sharing.links(edited.id))).toEqual([
			{ id: second, state: 'restored' }
		]);
		const same = browser();
		const newer = value(await same.save({ ...walk(), title: 'Other name' }, null));
		expect(await run(same, file.contents)).toMatchObject({ status: 'restored', added: 0 });
		expect(value(await same.load(newer.id)).hike.title).toBe('Other name');
		expect(value(await same.sharing.links(edited.id))).toHaveLength(2);
	});

	it('reuses a confirmed identical document after reopening without another write', async () => {
		const factory = new IDBFactory();
		const first = browser(factory);
		const version = value(await first.save(walk(), null));
		const id = value(await first.sharing.publish(version, WALK_TEXT));
		const methods: string[] = [];
		const next = browser(factory, (_url, init) => {
			methods.push(String(init.method));
			if (init.method === 'GET') {
				expect(_url).toBe('/api/hikes/' + id + '/status');
				expect(new Headers(init.headers).has('authorization')).toBe(true);
				return live(id);
			}
			return answer(init.method === 'PUT' ? 201 : 204);
		});
		expect(value(await next.sharing.publish(version, WALK_TEXT))).toBe(id);
		expect(methods).toEqual(['GET']);
		expect(value(await next.sharing.links(version.id))).toHaveLength(1);
		value(await next.sharing.stop(version.id, id));
		expect(value(await next.sharing.publish(version, WALK_TEXT))).not.toBe(id);
		expect(methods).toEqual(['GET', 'DELETE', 'PUT']);
	});
	it('does not reissue a confirmed link withdrawn during the existence check', async () => {
		const factory = new IDBFactory();
		const owner = browser(factory);
		const version = value(await owner.save(walk(), null));
		const id = value(await owner.sharing.publish(version, WALK_TEXT));
		const other = browser(factory, async () => {
			value(await owner.sharing.stop(version.id, id));
			return live(id);
		});
		expect(await other.sharing.publish(version, WALK_TEXT)).toEqual({
			ok: false,
			problem: 'conflict'
		});
		expect(value(await owner.sharing.links(version.id))).toHaveLength(0);
	});
	it.each([200, 404, 503])('never republishes an existing key on a %i read', async (status) => {
		const factory = new IDBFactory();
		const first = browser(factory);
		const version = value(await first.save(walk(), null));
		value(await first.sharing.publish(version, WALK_TEXT));
		const next = browser(factory, (_url, init) => {
			expect(init.method).toBe('GET');
			return status === 200 ? Promise.resolve(new Response(WALK_TEXT)) : answer(status);
		});
		expect((await next.sharing.publish(version, WALK_TEXT)).ok).toBe(false);
		expect(value(await next.sharing.links(version.id)).map((row) => row.state)).toEqual([
			'published'
		]);
	});
	it.each(['confirm', 'publish'] as const)(
		'refuses a stopped link on %s even if the public viewer still serves it',
		async (action) => {
			const factory = new IDBFactory();
			const owner = browser(factory);
			const version = value(await owner.save(walk(), null));
			const id = value(await owner.sharing.publish(version, WALK_TEXT));
			const next = browser(factory, () =>
				Promise.resolve(Response.json({ linkId: id, digest: null }))
			);
			const result =
				action === 'confirm'
					? await next.sharing.confirm(version, id)
					: await next.sharing.publish(version, WALK_TEXT);
			expect(result).toEqual({ ok: false, problem: 'withdrawal' });
			expect(value(await next.sharing.links(version.id))).toEqual([{ id, state: 'stopping' }]);
		}
	);
	it('recovers missing keys from independent parts while keeping publication and deletion blocked until both are restored', async () => {
		const factory = new IDBFactory();
		const store = browser(factory);
		const a = value(await store.save(walk(), null));
		const b = value(await store.save(walk('two'), null));
		const id = value(await store.sharing.publish(a, WALK_TEXT));
		const second = value(await store.sharing.publish(b, WALK_TEXT));
		const one = await run(store, [a, b], passphrase, 100);
		if (one.status !== 'download' || !one.part || !one.remaining)
			throw new Error('Expected continuation');
		const two = await run(store, { previous: one.part, remaining: one.remaining });
		if (two.status !== 'download') throw new Error('Expected backup');
		await transact(factory, 'readwrite', (tx) =>
			readRequest(tx.objectStore('withdrawals').clear())
		);
		expect(await run(store, one.contents)).toMatchObject({ status: 'restored', added: 0 });
		expect(
			await transact(factory, 'readonly', (tx) =>
				readRequest(tx.objectStore('withdrawals').getAllKeys())
			)
		).toEqual([id]);
		const failure = { ok: false, problem: 'unreadable' };
		expect(await store.removeMany([a])).toEqual(failure);
		expect(await store.sharing.publish(a, WALK_TEXT)).toEqual(failure);
		expect(await run(store, two.contents)).toMatchObject({ status: 'restored', added: 0 });
		expect(value(await store.sharing.links(a.id))).toEqual([{ id, state: 'restored' }]);
		expect(value(await store.sharing.links(b.id))).toEqual([{ id: second, state: 'restored' }]);
		value(await store.sharing.stop(a.id, id));
		value(await store.removeMany([a, b]));
	});
	it('never moves a lost key to a different owner when reconciling receipts', async () => {
		const factory = new IDBFactory();
		const store = browser(factory);
		const hike = value(await store.save(walk(), null));
		const id = value(await store.sharing.publish(hike, WALK_TEXT));
		const part = await run(store, null);
		if (part.status !== 'download') throw new Error('Expected backup');
		await transact(factory, 'readwrite', (tx) => {
			tx.objectStore('withdrawals').clear();
			tx.objectStore('settings').delete('link/' + id + '/' + hike.id);
			return readRequest(tx.objectStore('settings').add({ id: 'link/' + id + '/other' }));
		});
		expect(await run(store, part.contents)).toEqual({ status: 'failed', problem: 'conflict' });
		expect(
			await transact(factory, 'readonly', (tx) =>
				readRequest(tx.objectStore('withdrawals').count())
			)
		).toBe(0);
	});
	it('reserves the encrypted member and its ZIP headers before selecting the last hike', async () => {
		const store = browser();
		const a = value(await store.save(walk(), null));
		const b = value(await store.save(walk('two'), null));
		const base = await run(store, [a, b]);
		if (base.status !== 'download') throw new Error('Expected backup');
		for (let i = 0; i < 8; i++)
			value(await store.sharing.publish(a, WALK_TEXT.replace('Anna', 'Anna' + String(i))));
		const limit = base.contents.size + 512;
		const part = await run(store, [a, b], passphrase, limit);
		if (part.status !== 'download' || !part.part || !part.remaining)
			throw new Error('Expected continuation');
		expect(part.count).toBe(1);
		expect(part.contents.size).toBeLessThan(limit);
		const next = await run(store, { previous: part.part, remaining: part.remaining }, '', limit);
		expect(next).toMatchObject({ status: 'download', count: 1 });
		const restored = browser();
		expect(await run(restored, part.contents)).toMatchObject({ status: 'restored', added: 1 });
		expect(value(await restored.sharing.links(a.id))).toHaveLength(8);
	});
});
