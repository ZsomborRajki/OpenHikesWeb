import { IDBFactory, IDBObjectStore, IDBKeyRange } from 'fake-indexeddb';
import { describe, it, expect, vi } from 'vitest';
import { describeLibrary } from '../hike-library.contract.ts';
import { split } from '../records.ts';
import { walk, value } from '../library.fixtures.ts';
import { IndexedDBHikeLibrary } from './indexed-db-hike-library.ts';
import { databaseName, readRequest } from './library-database.ts';

function library(factory = new IDBFactory(), persist = () => Promise.resolve(false)) {
	return new IndexedDBHikeLibrary(
		() => factory,
		persist,
		(id) => IDBKeyRange.lowerBound(id, true)
	);
}
describeLibrary('IndexedDB library', () => library());

async function seed(factory: IDBFactory, version: number, rows: unknown[], store = 'hikes') {
	const request = factory.open(databaseName, version);
	request.onupgradeneeded = () => {
		const table = request.result.createObjectStore(store, { keyPath: 'id' });
		for (const row of rows) table.add(row);
	};
	await readRequest(request);
	return request.result;
}

function extremeHike() {
	const point = { latitude: 45, longitude: 10 };
	return {
		...walk(),
		route: [
			{ ...point, seconds: 0, elevation: -1e308 },
			{ ...point, seconds: 10, elevation: 1e308 }
		]
	};
}

describe('IndexedDB storage', () => {
	it.each(['valid', 'totals', 'corrupt', 'orphan'])(
		'migrates only intact v2 pairs, keeping their data and revisions (%s)',
		async (mode) => {
			const factory = new IDBFactory();
			const old = factory.open(databaseName, 2);
			old.onupgradeneeded = () => {
				const db = old.result;
				const summaries = db.createObjectStore('summaries', { keyPath: 'id' });
				const details = db.createObjectStore('details', { keyPath: 'id' });
				db.createObjectStore('settings', { keyPath: 'id' });
				const { summary, detail } = split(walk(), 'version', crypto.randomUUID());
				const legacy: Partial<typeof summary> = { ...summary };
				Reflect.deleteProperty(legacy, 'outing');
				Reflect.deleteProperty(legacy, 'address');
				Reflect.deleteProperty(legacy, 'notes');
				Reflect.deleteProperty(legacy, 'placeNames');
				if (mode !== 'orphan') summaries.add(legacy);
				if (mode === 'totals' && detail.analysis)
					Reflect.deleteProperty(detail.analysis, 'surfaceRuns');
				details.add(mode === 'corrupt' ? { ...detail, route: [] } : detail);
			};
			await readRequest(old);
			old.result.close();
			const store = library(factory);
			if (mode === 'valid' || mode === 'totals') {
				const [row] = value(await store.list());
				expect(row?.notes).toEqual(walk().notes);
				expect(value(await store.open(row?.address ?? ''))).toEqual({
					hike:
						mode === 'valid'
							? walk()
							: { ...walk(), analysis: { ...walk().analysis, surfaceRuns: [] } },
					revision: 'version'
				});
			} else {
				expect(await store.list()).toEqual({ ok: false, problem: 'unreadable' });
				const inspect = factory.open(databaseName);
				await readRequest(inspect);
				expect(inspect.result.version).toBe(2);
				inspect.result.close();
			}
		}
	);
	it.each([3, 4, 5])(
		'projects the clock without changing a v%i address or revision',
		async (version) => {
			const factory = new IDBFactory();
			const old = factory.open(databaseName, version);
			const hike = version === 4 ? extremeHike() : walk();
			const pair = split(hike, 'revision', crypto.randomUUID());
			old.onupgradeneeded = () => {
				const db = old.result;
				const summaries = db.createObjectStore('summaries', { keyPath: 'id' });
				summaries.createIndex('address', 'address', { unique: true });
				const legacy = { ...pair.summary };
				if (version < 5) Reflect.deleteProperty(legacy, 'outing');
				summaries.add(legacy);
				db.createObjectStore('details', { keyPath: 'id' }).add(pair.detail);
				db.createObjectStore('settings', { keyPath: 'id' });
			};
			await readRequest(old);
			old.result.close();
			const store = library(factory);
			expect(value(await store.list())).toEqual([pair.summary]);
			expect(value(await store.open(pair.summary.address))).toEqual({
				hike,
				revision: 'revision'
			});
		}
	);
	it('preserves finite v1 heights even when their difference overflows', async () => {
		const factory = new IDBFactory();
		const hike = extremeHike();
		(await seed(factory, 1, [hike])).close();
		const store = library(factory);
		expect(value(await store.list())[0]?.outing).toMatchObject({ climb: null, highest: 1e308 });
		expect(value(await store.load(hike.id)).hike).toEqual(hike);
	});
	it('migrates earlier hikes together', async () => {
		const factory = new IDBFactory();
		(await seed(factory, 1, [walk(), walk('two')])).close();
		const store = library(factory);
		expect(value(await store.list())).toHaveLength(2);
		expect(value(await store.load('lake')).hike).toEqual(walk());
	});
	it('adds no inferred stretches to a v1 hike that stores totals alone', async () => {
		const factory = new IDBFactory();
		const hike = walk();
		const analysis = { ...hike.analysis };
		Reflect.deleteProperty(analysis, 'surfaceRuns');
		(await seed(factory, 1, [{ ...hike, analysis }])).close();
		const result = value(await library(factory).load(hike.id));
		expect(result.hike.analysis).toEqual({ ...analysis, surfaceRuns: [] });
	});
	it('upgrades a v4 library before allowing map ownership and fences older writers', async () => {
		const factory = new IDBFactory();
		const old = factory.open(databaseName, 4);
		const row = split(walk(), 'old', crypto.randomUUID());
		old.onupgradeneeded = () => {
			const summaries = old.result.createObjectStore('summaries', { keyPath: 'id' });
			summaries.createIndex('address', 'address', { unique: true });
			const oldSummary = { ...row.summary };
			Reflect.deleteProperty(oldSummary, 'outing');
			summaries.put(oldSummary);
			old.result.createObjectStore('details', { keyPath: 'id' }).put(row.detail);
			old.result.createObjectStore('settings', { keyPath: 'id' });
		};
		await readRequest(old);
		old.result.close();
		expect(value(await library(factory).load('lake')).revision).toBe('old');
		await expect(readRequest(factory.open(databaseName, 4))).rejects.toMatchObject({
			name: 'VersionError'
		});
	});
	it.each([1, 8])(
		'leaves a database of version %i alone when it cannot read it',
		async (version) => {
			const factory = new IDBFactory();
			const rows = [walk(), { ...walk('z'), route: [{}] }];
			(await seed(factory, version, rows)).close();
			expect(await library(factory).save(walk('other'), null)).toEqual({
				ok: false,
				problem: version === 1 ? 'unreadable' : 'newer'
			});
			const request = factory.open(databaseName);
			await readRequest(request);
			expect(request.result.version).toBe(version);
			expect(
				await readRequest(request.result.transaction('hikes').objectStore('hikes').getAll())
			).toEqual(rows);
			request.result.close();
		}
	);
	it.each([1, 2, 3, 4, 5])('rejects unexpected stores at version %i', async (version) => {
		const factory = new IDBFactory();
		(await seed(factory, version, [], 'other')).close();
		expect(await library(factory).list()).toEqual({ ok: false, problem: 'unreadable' });
	});
	it.each(['revision', 'outline', 'missing', 'malformed'])(
		'preserves unreadable current records with a %s fault',
		async (fault) => {
			const factory = new IDBFactory();
			const store = library(factory);
			const initial = value(await store.save(walk(), null));
			const request = factory.open(databaseName);
			await readRequest(request);
			const db = request.result;
			const tx = db.transaction(['summaries', 'details'], 'readwrite');
			const summaries = tx.objectStore('summaries');
			const bad =
				fault === 'outline'
					? { ...initial, outline: initial.outline.slice(1) }
					: fault === 'revision'
						? { ...initial, revision: 'other' }
						: { id: initial.id };
			if (fault === 'missing') await readRequest(tx.objectStore('details').delete(initial.id));
			else await readRequest(summaries.put(bad));
			const expected = { ok: false, problem: 'unreadable' };
			if (fault === 'malformed' || fault === 'missing')
				expect(await store.list()).toEqual(expected);
			expect(await store.load(initial.id)).toEqual(expected);
			expect(await store.save(walk(), initial.revision)).toEqual(expected);
			expect(await store.remove(initial.id, initial.revision)).toEqual(expected);
			expect(
				await readRequest(db.transaction('summaries').objectStore('summaries').get(initial.id))
			).toEqual(fault === 'missing' ? initial : bad);
			db.close();
		}
	);
	it('lists a thousand outlines without reading a single line', async () => {
		const factory = new IDBFactory();
		const store = library(factory);
		value(await store.list());
		const request = factory.open(databaseName);
		await readRequest(request);
		const db = request.result;
		const tx = db.transaction(['summaries', 'details'], 'readwrite');
		const hike = walk();
		for (let i = 0; i < 1000; i++) {
			const { summary, detail } = split({ ...hike, id: String(i) }, String(i), crypto.randomUUID());
			tx.objectStore('summaries').add(summary);
			tx.objectStore('details').add(detail);
		}
		db.close();
		using get = vi.spyOn(IDBObjectStore.prototype, 'get');
		using all = vi.spyOn(IDBObjectStore.prototype, 'getAll');
		const rows = value(await store.list());
		expect(rows).toHaveLength(1000);
		expect(get).not.toHaveBeenCalled();
		expect(all.mock.contexts.length).toBeGreaterThan(1);
		expect(new Set(all.mock.contexts.map((context) => (context as IDBObjectStore).name))).toEqual(
			new Set(['summaries'])
		);
	});
	it('reports an old tab holding an upgrade and can retry when it closes', async () => {
		const factory = new IDBFactory();
		const db = await seed(factory, 1, [walk()]);
		expect(await library(factory).list()).toEqual({ ok: false, problem: 'blocked' });
		db.close();
		expect(value(await library(factory).list())).toHaveLength(1);
	});
	it('reports unavailable storage rather than an empty list', async () => {
		const store = new IndexedDBHikeLibrary(() => {
			throw new DOMException('Denied', 'SecurityError');
		});
		expect(await store.list()).toEqual({ ok: false, problem: 'unavailable' });
	});
	it.each([true, false, 'denied'])(
		'requests persistence once even across tabs with outcome %s',
		async (granted) => {
			const factory = new IDBFactory();
			const persist = vi.fn(() =>
				typeof granted === 'string' ? Promise.reject(new Error('denied')) : Promise.resolve(granted)
			);
			const store = library(factory, persist);
			await store.list();
			expect(persist).not.toHaveBeenCalled();
			const results = await Promise.all([
				store.save(walk(), null),
				library(factory, persist).save(walk('two'), null)
			]);
			expect(results.every((result) => result.ok)).toBe(true);
			expect(persist).toHaveBeenCalledOnce();
		}
	);
	it('commits and notifies other tabs before a persistence request settles', async () => {
		const factory = new IDBFactory();
		const permission = Promise.withResolvers<boolean>();
		const store = library(factory, () => permission.promise);
		const other = library(factory);
		const heard = Promise.withResolvers<undefined>();
		const off = other.subscribe(() => heard.resolve(undefined));
		const fail = store.subscribe(() => {
			throw new Error('Bad observer');
		});
		try {
			const saved = value(await store.save(walk(), null));
			await heard.promise;
			expect(value(await other.load(saved.id)).revision).toBe(saved.revision);
		} finally {
			permission.resolve(false);
			off();
			fail();
		}
	});
	it('reports a committed change even if broadcasting fails', async () => {
		using broken = vi.spyOn(BroadcastChannel.prototype, 'postMessage').mockImplementation(() => {
			throw new Error('Closed');
		});
		const store = library();
		const saved = value(await store.save(walk(), null));
		value(await store.remove(saved.id, saved.revision));
		expect(broken).toHaveBeenCalledTimes(2);
	});
	it.each(['synchronous', 'queued'])('rolls back both stores on a %s quota error', async (mode) => {
		const store = library();
		const first = value(await store.save(walk(), null));
		// eslint-disable-next-line @typescript-eslint/unbound-method -- Applied to the receiving store with call below.
		const put = IDBObjectStore.prototype.put;
		using fault = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
			this: IDBObjectStore,
			row: unknown
		) {
			if (this.name === 'details') {
				const full = () => {
					throw new DOMException('Full', 'QuotaExceededError');
				};
				if (mode === 'synchronous') return full();
				// Use fake-indexeddb’s request queue to fail inside its backend,
				// after the summary write and before the persistence marker read.
				const queue = this.transaction as IDBTransaction & {
					_execRequestAsync(args: {
						source: IDBObjectStore;
						operation: () => never;
					}): IDBRequest<IDBValidKey>;
				};
				return queue._execRequestAsync({ source: this, operation: full });
			}
			return put.call(this, row);
		});
		expect(await store.save({ ...walk(), title: 'Changed' }, first.revision)).toEqual({
			ok: false,
			problem: 'full'
		});
		expect(fault).toHaveBeenCalledTimes(2);
		expect(value(await store.list())).toEqual([first]);
		expect(value(await store.load('lake')).hike).toEqual(walk());
	});
});
