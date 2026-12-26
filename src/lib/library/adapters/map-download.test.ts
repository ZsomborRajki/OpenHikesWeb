import { MAP_LIMIT } from './map-index.ts';
import { describe, it, expect, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { walk, value } from '../library.fixtures.ts';
import { IndexedDBHikeLibrary } from './indexed-db-hike-library.ts';
import { download } from './map-download.ts';
import { databaseName, readRequest, transact } from './library-database.ts';
import { kept, status, replace } from './map-store.ts';
import { TILE_SERVER } from '#lib/tiles/tile-manifest.ts';

function listing(id = '1') {
	return JSON.stringify({
		version: 1,
		revision: Number(id),
		basemaps: [{ name: 'planet-' + id, schema: 4, maximumZoom: 15 }],
		routing: [{ name: 'routing', generation: 1, zoom: 12 }],
		elevation: [{ name: 'elevation', generation: 1, zoom: 12 }]
	});
}
const world = 'planet-1/0/0/0.mvt';
async function setup() {
	const factory = new IDBFactory();
	const library = new IndexedDBHikeLibrary(
		() => factory,
		() => Promise.resolve(false)
	);
	const controller = new AbortController();
	const hike = walk();
	const { id, revision } = value(await library.save(hike, null));
	const job = {
		id,
		revision,
		stamp: null,
		signal: controller.signal,
		line: hike.route,
		report: vi.fn()
	};
	const read = vi.fn<typeof fetch>((url) => {
		if (typeof url !== 'string') throw new Error('URL expected');
		if (url.endsWith('/manifest.json')) return Promise.resolve(new Response(listing()));
		if (url.endsWith('.bin')) return Promise.resolve(new Response(null, { status: 204 }));
		return Promise.resolve(new Response('tile'));
	});
	const deps = {
		factory,
		read,
		estimate: () => Promise.resolve({ quota: 1e9, usage: 0 }),
		random: () => crypto.randomUUID()
	};
	return { factory, library, job, hike, controller, deps };
}
describe('Keeping a map', () => {
	it('shares bytes across owners and releases the last copy with the hike', async () => {
		const { job, deps, factory, library, hike } = await setup();
		await download(deps, job);
		const first = await status(factory, job);
		expect(first.bytes).toBeGreaterThan(0);
		expect(first.total).toBe(first.bytes);
		expect(await kept(factory, 'manifest.json')).toBe(listing());
		expect(await kept(factory, world)).toEqual(new TextEncoder().encode('tile').buffer);
		for (const [url, init] of deps.read.mock.calls) {
			expect(typeof url === 'string' && url.startsWith(TILE_SERVER + '/')).toBe(true);
			expect(init).toMatchObject({
				credentials: 'omit',
				cache: 'no-store',
				referrerPolicy: 'no-referrer',
				redirect: 'error'
			});
		}
		const other = value(await library.save(walk('two'), null));
		deps.read.mockClear();
		await download(deps, { ...job, id: other.id, revision: other.revision });
		expect(deps.read).toHaveBeenCalledTimes(1);
		expect((await status(factory, other)).total).toBe(first.total);
		const renamed = value(await library.save({ ...hike, title: 'Hill' }, job.revision));
		expect((await status(factory, renamed)).stamp).toBe(first.stamp);
		const edited = value(
			await library.save({ ...hike, route: [...hike.route].reverse() }, renamed.revision)
		);
		expect((await status(factory, edited)).bytes).toBe(0);
		expect(await kept(factory, world)).toBeDefined();
		value(await library.remove(other.id, other.revision));
		expect(await kept(factory, world)).toBeUndefined();
		expect(await kept(factory, 'manifest.json')).toBeUndefined();
	});
	it('keeps previously downloaded coverage with two generations of the tile server', async () => {
		const { factory, job, library } = await setup();
		const file = new ArrayBuffer(3);
		await replace(
			factory,
			job,
			{ manifest: listing(), paths: [world], data: new Map([[world, file]]), stamp: 'one' },
			job.signal
		);
		expect(await kept(factory, 'planet-3/0/0/0.mvt')).toEqual(file);
		const second = value(await library.save(walk('two'), null));
		await replace(
			factory,
			{ ...second, stamp: null },
			{ manifest: listing('2'), paths: [], data: new Map(), stamp: 'two' },
			job.signal
		);
		expect(await kept(factory, 'planet-2/0/0/0.mvt')).toEqual(file);
		expect(await kept(factory, 'planet-2/1/1/0.mvt')).toBeUndefined();
		expect(await kept(factory, 'trails/1/0/0.bin')).toBeUndefined();
		await replace(factory, { ...job, stamp: 'one' }, null, job.signal);
		expect(await kept(factory, world)).toBeUndefined();
	});
	it('preserves ownership and tile bytes when an older writer cannot open a newer database', async () => {
		const { factory, job, library, deps } = await setup();
		await download(deps, job);
		await expect(readRequest(factory.open(databaseName, 4))).rejects.toMatchObject({
			name: 'VersionError'
		});
		const before = await status(factory, job);
		const newer = factory.open(databaseName, 8);
		await readRequest(newer);
		newer.result.close();
		expect(await library.remove(job.id, job.revision)).toEqual({ ok: false, problem: 'newer' });
		await expect(
			replace(factory, { ...job, stamp: before.stamp }, null, job.signal)
		).rejects.toMatchObject({ name: 'VersionError' });
		const inspect = factory.open(databaseName);
		await readRequest(inspect);
		const tx = inspect.result.transaction(['summaries', 'details', 'settings']);
		const settings = tx.objectStore('settings');
		const rows = await Promise.all([
			readRequest(tx.objectStore('summaries').get(job.id)),
			readRequest(tx.objectStore('details').get(job.id)),
			readRequest(settings.get('offline-maps-v1')),
			readRequest(settings.get(['offline', world]))
		]);
		inspect.result.close();
		expect(rows).toMatchObject([
			{ revision: job.revision },
			{ revision: job.revision },
			{ maps: [{ stamp: before.stamp, owner: job.id }] },
			{ buffer: new TextEncoder().encode('tile').buffer }
		]);
	});
	it('leaves the old map intact after cancellation, server retirement and competing changes', async () => {
		const { factory, job, deps, controller } = await setup();
		await download(deps, job);
		const first = await status(factory, job);
		await expect(download(deps, job)).rejects.toThrow('conflict');
		await expect(replace(factory, job, null, job.signal)).rejects.toThrow('conflict');
		const next = { ...job, stamp: first.stamp };
		deps.read.mockResolvedValueOnce(new Response(listing('0')));
		await expect(download(deps, next)).rejects.toThrow('manifest');
		deps.read
			.mockResolvedValueOnce(new Response(listing('2')))
			.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })));
		await expect(download(deps, next)).rejects.toThrow('network');
		deps.read
			.mockResolvedValueOnce(new Response(listing('2')))
			.mockImplementation(() => Promise.resolve(new Response(null, { status: 410 })));
		await expect(download(deps, next)).rejects.toThrow('network');
		deps.read.mockResolvedValueOnce(new Response(listing('2')));
		deps.read.mockImplementation(() => Promise.resolve(new Response('tile')));
		next.report.mockImplementation(() => controller.abort());
		await expect(download(deps, next)).rejects.toThrow();
		expect(await status(factory, job)).toEqual(first);
	});
	it('checks remaining space before asking and caps bytes while streaming', async () => {
		const { deps, job, factory } = await setup();
		const attempt = (quota: number) =>
			download({ ...deps, estimate: () => Promise.resolve({ quota }) }, job);
		await expect(attempt(0)).rejects.toThrow('full');
		expect(deps.read).not.toHaveBeenCalled();
		await expect(attempt(8 * 1024 * 1024 + 100)).rejects.toThrow('full');
		expect(deps.read).toHaveBeenCalledTimes(1);
		deps.read.mockResolvedValueOnce(new Response(new Uint8Array(66000)));
		await expect(download(deps, job)).rejects.toThrow('size');
		expect((await status(factory, job)).total).toBe(0);
	});
	it.each(['full', 'size'])(
		'counts retained exclusive tiles before requesting more for a %s map',
		async (reason) => {
			const { factory, job, deps } = await setup();
			const maps = [
				{
					owner: job.id,
					stamp: 'one',
					manifest: listing(),
					files: new Map([[world, reason === 'full' ? 1000000 : MAP_LIMIT]])
				}
			];
			if (reason === 'full')
				maps.push({
					owner: 'another',
					stamp: 'other',
					manifest: listing(),
					files: new Map([['large', 3 * MAP_LIMIT - 1000000]])
				});
			await transact(factory, 'readwrite', (tx) => {
				tx.objectStore('settings').put({ id: 'offline-maps-v1', maps });
				return Promise.resolve();
			});
			await expect(download(deps, { ...job, stamp: 'one' })).rejects.toThrow(reason);
			expect(deps.read).toHaveBeenCalledTimes(1);
		}
	);
	it('rejects a late commit after a delete and a tile lost during reuse', async () => {
		const { factory, job, library } = await setup();
		await expect(
			replace(
				factory,
				job,
				{ stamp: 'late', paths: [world], manifest: listing(), data: new Map() },
				job.signal
			)
		).rejects.toThrow('conflict');
		value(await library.remove(job.id, job.revision));
		await expect(replace(factory, job, null, job.signal)).rejects.toThrow('conflict');
		expect(await kept(factory, world)).toBeUndefined();
	});
});
