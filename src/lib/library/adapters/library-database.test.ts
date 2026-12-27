import { mapPlan } from '../map-plan.ts';
import { describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { walk, value } from '../library.fixtures.ts';
import { split } from '../records.ts';
import { IndexedDBHikeLibrary } from './indexed-db-hike-library.ts';
import { databaseName, readRequest } from './library-database.ts';
import { idFor } from './link-records.ts';
import { kept, status } from './map-store.ts';

const tile = 'planet-1/0/0/0.mvt';
const buffer = new Uint8Array([5, 6, 7]).buffer;
const listing = {
	version: 1,
	revision: 1,
	basemaps: [{ name: 'planet-1', schema: 4, maximumZoom: 15 }],
	routing: [{ name: 'routing', generation: 1, zoom: 12 }],
	elevation: [{ name: 'elevation', generation: 1, zoom: 12 }]
};
function pack(hike = walk()) {
	const files = new Map(mapPlan(listing, hike.route).map((path) => [path, buffer.byteLength]));
	return { owner: hike.id, stamp: 'map', manifest: JSON.stringify(listing), files };
}
function storeMaps(settings: IDBObjectStore, maps: ReturnType<typeof pack>[]) {
	settings.put({ id: 'offline-maps-v1', maps });
	for (const map of maps)
		for (const path of map.files.keys()) settings.put({ id: ['offline', path], buffer });
}
function shifted(id: string) {
	const hike = walk(id);
	return {
		...hike,
		route: hike.route.map((point) => ({ ...point, longitude: point.longitude + 1 }))
	};
}
async function earlier(version: number, draft: boolean, missing?: 'receipt' | 'store' | 'key') {
	const factory = new IDBFactory();
	const key = 'ab'.repeat(32);
	const id = await idFor(key);
	const { summary, detail } = split(walk(), 'saved', crypto.randomUUID());
	const owner = summary.id;
	const old = factory.open(databaseName, version);
	old.onupgradeneeded = () => {
		const db = old.result;
		const summaries = db.createObjectStore('summaries', { keyPath: 'id' });
		summaries.createIndex('address', 'address', { unique: true });
		const legacy = { ...summary };
		if (draft) Reflect.deleteProperty(legacy, 'outing');
		summaries.add(legacy);
		db.createObjectStore('details', { keyPath: 'id' }).add(detail);
		const settings = db.createObjectStore('settings', { keyPath: 'id' });
		storeMaps(settings, [pack()]);
		if (version === 6) {
			if (missing !== 'store') {
				const links = db.createObjectStore('withdrawals', { keyPath: 'id' });
				if (missing !== 'key') links.add({ id, owner, key, state: 'published' });
			}
			if (missing !== 'receipt') settings.add({ id: 'link/' + id + '/' + owner });
		}
	};
	await readRequest(old);
	old.result.close();
	const send = vi.fn(() => Promise.resolve(new Response(null, { status: 503 })));
	const store = new IndexedDBHikeLibrary(
		() => factory,
		() => Promise.resolve(false),
		undefined,
		send
	);
	return { factory, store, send, summary, id };
}
describe('Upgrading private libraries', () => {
	it.each([5, 6])(
		'regenerates a v%i outline with an isolated fix during upgrade',
		async (version) => {
			const { factory, store, summary, id } = await earlier(version, false);
			const first = { latitude: 41, longitude: 10 };
			const last = { latitude: 41, longitude: 10.01 };
			const hike = {
				...walk(),
				route: [{ latitude: 41, longitude: 9.99 }, { ...first, startsSegment: true }, last]
			};
			const pair = split(hike, summary.revision, summary.address);
			const old = factory.open(databaseName, version);
			await readRequest(old);
			const tx = old.result.transaction(['summaries', 'details'], 'readwrite');
			tx.objectStore('summaries').put({ ...pair.summary, outline: [first, last] });
			tx.objectStore('details').put(pair.detail);
			old.result.close();
			expect(value(await store.list())).toEqual([pair.summary]);
			expect(value(await store.open(summary.address))).toEqual({
				revision: summary.revision,
				hike
			});
			if (version === 6)
				expect(value(await store.sharing.links(summary.id))).toEqual([{ id, state: 'published' }]);
		}
	);
	it('drops unusable map coverage without touching the hike or withdrawal record', async () => {
		const { factory, store, summary, id } = await earlier(6, false);
		const old = factory.open(databaseName, 6);
		await readRequest(old);
		const tx = old.result.transaction('settings', 'readwrite');
		storeMaps(tx.objectStore('settings'), [{ ...pack(), manifest: '{}' }]);
		old.result.close();
		expect(await kept(factory, tile)).toBeUndefined();
		expect(value(await store.list())).toEqual([summary]);
		expect(value(await store.sharing.links(summary.id))).toEqual([{ id, state: 'published' }]);
	});
	it('releases the last v5 map when the v6 writer already removed the hike', async () => {
		const { factory, store, summary } = await earlier(5, true);
		const old = factory.open(databaseName, 6);
		old.onupgradeneeded = () => {
			old.result.createObjectStore('withdrawals', { keyPath: 'id' });
		};
		await readRequest(old);
		const tx = old.result.transaction(['details', 'summaries'], 'readwrite');
		tx.objectStore('details').delete(summary.id);
		tx.objectStore('summaries').delete(summary.id);
		old.result.close();
		expect(value(await store.list())).toEqual([]);
		expect(await kept(factory, tile)).toBeUndefined();
		expect(await kept(factory, 'manifest.json')).toBeUndefined();
	});
	it('releases only stale coverage after a v6 edit, preserving shared bytes, addresses and links', async () => {
		const { factory, store, summary, id } = await earlier(6, true);
		const old = factory.open(databaseName, 6);
		await readRequest(old);
		const tx = old.result.transaction(['details', 'summaries', 'settings'], 'readwrite');
		const edited = shifted(summary.id);
		const other = shifted('second');
		const live = pack(other);
		const stale = pack();
		const exclusive = [...stale.files.keys()].find((path) => !live.files.has(path));
		if (!exclusive) throw new Error('Expected distinct route coverage');
		storeMaps(tx.objectStore('settings'), [stale, live]);
		const first = split(edited, 'changed', summary.address);
		const second = split(other, 'other', crypto.randomUUID());
		for (const pair of [first, second]) {
			tx.objectStore('details').put(pair.detail);
			tx.objectStore('summaries').put(pair.summary);
		}
		old.result.close();
		expect(value(await store.open(summary.address))).toEqual({ hike: edited, revision: 'changed' });
		expect(value(await store.sharing.links(summary.id))).toEqual([{ id, state: 'published' }]);
		expect((await status(factory, first.summary)).stamp).toBeNull();
		expect((await status(factory, second.summary)).stamp).toBe('map');
		expect(await kept(factory, tile)).toEqual(buffer);
		expect(await kept(factory, exclusive)).toBeUndefined();
	});
	it.each([
		[5, true],
		[6, true],
		[6, false]
	] as const)(
		'preserves addresses, receipts and map bytes from version %i (early build %s)',
		async (version, draft) => {
			const { factory, store, summary, id, send } = await earlier(version, draft);
			expect(value(await store.list())).toEqual([summary]);
			expect(value(await store.open(summary.address))).toEqual({ revision: 'saved', hike: walk() });
			await expect(readRequest(factory.open(databaseName, version))).rejects.toMatchObject({
				name: 'VersionError'
			});
			const renamed = value(await store.save({ ...walk(), title: 'Renamed' }, summary.revision));
			expect((await status(factory, renamed)).stamp).toBe('map');
			if (version === 6) {
				expect(value(await store.sharing.links(summary.id))).toEqual([{ id, state: 'published' }]);
				expect(await store.remove(renamed.id, renamed.revision)).toEqual({
					ok: false,
					problem: 'withdrawal'
				});
				expect(send).toHaveBeenCalledOnce();
				expect(value(await store.sharing.links(summary.id))).toEqual([{ id, state: 'stopping' }]);
				expect(await kept(factory, tile)).toEqual(buffer);
				send.mockResolvedValue(new Response(null, { status: 204 }));
			}
			value(await store.remove(renamed.id, renamed.revision));
			expect(await kept(factory, tile)).toBeUndefined();
		}
	);
	it.each(['receipt', 'key'] as const)(
		'blocks deletion with a missing %s and keeps the map',
		async (missing) => {
			const { factory, store, summary, send } = await earlier(6, false, missing);
			expect(await store.remove(summary.id, summary.revision)).toEqual({
				ok: false,
				problem: 'unreadable'
			});
			expect(send).not.toHaveBeenCalled();
			expect(value(await store.list())).toEqual([summary]);
			expect(await kept(factory, tile)).toEqual(buffer);
		}
	);
	it('aborts the upgrade if the withdrawals store disappeared', async () => {
		const { factory, store } = await earlier(6, false, 'store');
		expect(await store.list()).toEqual({ ok: false, problem: 'unreadable' });
		const inspect = factory.open(databaseName);
		await readRequest(inspect);
		expect(inspect.result.version).toBe(6);
		inspect.result.close();
	});
});
