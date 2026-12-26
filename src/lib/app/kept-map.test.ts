import { it, describe, expect, vi, afterEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { walk, value } from '#lib/library/library.fixtures.ts';
import { IndexedDBHikeLibrary } from '#lib/library/adapters/indexed-db-hike-library.ts';
import { replace } from '#lib/library/adapters/map-store.ts';
import { TILE_SERVER } from '#lib/tiles/tile-manifest.ts';
import { answerMap, mapResource } from './kept-map.ts';

describe('Offline vector tiles', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});
	it('asks MapLibre to try the retained parent across differently named archives', async () => {
		const factory = new IDBFactory();
		vi.stubGlobal('indexedDB', factory);
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
		const library = new IndexedDBHikeLibrary(
			() => factory,
			() => Promise.resolve(false)
		);
		const file = new Uint8Array([5, 6]);
		for (const [name, zoom, x] of [
			['old-land', 14, 8],
			['new-land', 15, 234]
		] as const) {
			const owner = value(await library.save(walk(name), null));
			const manifest = JSON.stringify({
				version: 1,
				revision: 1,
				basemaps: [{ name, schema: 4, maximumZoom: zoom }]
			});
			const path = [name, zoom, x, 0].join('/') + '.mvt';
			await replace(
				factory,
				{ ...owner, stamp: null },
				{ stamp: name, manifest, paths: [path], data: new Map([[path, file.buffer]]) },
				new AbortController().signal
			);
		}
		const answer = (path: string) => answerMap(new Request(TILE_SERVER + '/' + path), path);
		expect((await answer('new-land/15/16/0.mvt')).status).toBe(404);
		expect(await (await answer('new-land/14/8/0.mvt')).arrayBuffer()).toEqual(file.buffer);
		expect((await answer('routing/12/16/0.bin')).type).toBe('error');
		expect(mapResource(new URL(TILE_SERVER + '/new-land/15/16/0.mvt'))).toBe(true);
		expect(mapResource(new URL('https://example.org/new-land/15/16/0.mvt'))).toBe(false);
	});
});
