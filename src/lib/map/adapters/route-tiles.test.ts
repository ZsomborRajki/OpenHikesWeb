import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { HttpSquareSource } from '#lib/tiles/adapters/http-square-source.ts';
import { InMemorySquareSource } from '#lib/tiles/adapters/in-memory-square-source.ts';
import { MapScene } from '../map-scene.svelte.ts';
import { squaresFor } from '../routes/route-grid.ts';
import { readRouteSquare } from '../routes/route-square.ts';
import { SketchRoutes } from './sketch-routes.ts';
import { RouteTiles } from './route-tiles.ts';

const file = readFileSync(new URL('../routes/fixtures/11-761-541.bin', import.meta.url));
const tile = { zoom: 13, x: 4334, y: 2934 };
const signal = new AbortController().signal;
describe('hiking routes on a map tile', () => {
	it('only reports route presses on an enabled sketch overlay', async () => {
		const source = new InMemorySquareSource({ 'routes/11/761/541': file });
		const routes = new SketchRoutes({ squares: source, inflate: inflateRaw });
		let presses = 0;
		routes.listen(() => {
			presses++;
		});
		const at = { longitude: 10.3, latitude: 45.3 };
		await routes.press(at);
		await routes.press({ longitude: 0, latitude: 0 });
		routes.setEnabled(false);
		await routes.press(at);
		expect(presses).toBe(1);
	});
	it('decodes the Italian routes once and keeps the selected route with its press', async () => {
		const groups = await readRouteSquare(file, inflateRaw);
		expect(groups).toHaveLength(12);
		const routes = groups[0]?.routes ?? [];
		expect(routes[0]).toMatchObject({
			name: 'Sentiero Ovest Via dei Crinali',
			id: 20659224,
			network: 1,
			symbol: 'white:red::SO:white'
		});
		const scene = new MapScene();
		scene.showRoutes({ routes, at: { latitude: 45, longitude: 10 } });
		expect(scene.routeSheet).toMatchObject({ routes });
		scene.showRoutes();
		expect(scene.routeSheet).toBeUndefined();
	});
	it('asks at each storage zoom and wraps a tile buffer across the date line', () => {
		for (const [zoom, storage] of [
			[6, 7],
			[8, 7],
			[9, 9],
			[10, 9],
			[11, 10],
			[12, 10],
			[13, 11]
		] as const) {
			const squares = squaresFor({ zoom, x: 0, y: 2 });
			expect(squares[0]?.zoom).toBe(storage);
			expect(squares[0]?.x).toBeGreaterThan(0);
			expect(squares.some((s) => s.x === 0)).toBe(true);
		}
		expect(squaresFor({ zoom: 5, x: 1, y: 1 })).toEqual([]);
	});
	it('shares an index between adjacent reads and evicts old squares as the map moves', async () => {
		let reads = 0;
		const source = new InMemorySquareSource({ 'routes/11/761/541': file });
		const tiles = new RouteTiles(
			source,
			(body, length) => {
				reads++;
				return inflateRaw(body, length);
			},
			() => 'one'
		);
		const ask = () => tiles.tile(tile, signal);
		const [first, second] = await Promise.all([ask(), ask()]);
		expect(first).toEqual(second);
		expect(new TextDecoder().decode(first.data)).toContain('Sentiero Ovest');
		expect(await ask()).toEqual(first);
		expect(reads).toBe(1);
		for (let i = 0; i < 60; i++) await tiles.tile({ ...tile, x: 10 * i }, signal);
		expect(await ask()).toEqual(first);
		expect(reads).toBe(2);
		await expect(tiles.tile(tile, AbortSignal.abort())).rejects.toThrow();
	});
	it('retries missing and unreadable squares and reloads held tiles after an archive change', async () => {
		let revision = 1;
		let now = 0;
		let attempts = 0;
		const source = new HttpSquareSource({
			server: 'https://tiles.example',
			now: () => now,
			fetch: (url) => {
				if (url.endsWith('manifest.json'))
					return Promise.resolve(
						Response.json({
							version: 1,
							revision,
							routes: [{ name: 'routes-' + String(revision), zoom: 11, generation: 1 }]
						})
					);
				if (!url.endsWith('11/761/541.bin'))
					return Promise.resolve(new Response(null, { status: 204 }));
				attempts++;
				if (attempts === 1) return Promise.resolve(new Response(null, { status: 503 }));
				if (attempts === 2) return Promise.resolve(new Response('broken'));
				return Promise.resolve(new Response(file));
			}
		});
		const tiles = new RouteTiles(source, inflateRaw, () => source.archive('routes'));
		const ask = () => tiles.tile(tile, signal);
		expect((await ask()).partial).toBe(true);
		expect((await ask()).partial).toBe(true);
		expect((await ask()).partial).toBe(false);
		expect((await ask()).archive).toBe('routes-1');
		expect(attempts).toBe(3);
		revision++;
		now += 3600001;
		expect((await ask()).archive).toBe('routes-2');
		expect(attempts).toBe(4);
	});

	it('discards an old success that arrives after a concurrent reader switched archives', async () => {
		const started = Promise.withResolvers<undefined>();
		const delayed = Promise.withResolvers<Response>();
		let revision = 1;
		let now = 0;
		let fresh = 0;
		const source = new HttpSquareSource({
			server: 'https://tiles.example',
			now: () => now,
			fetch: (url) => {
				if (url.endsWith('manifest.json'))
					return Promise.resolve(
						Response.json({
							version: 1,
							revision,
							routes: [{ name: 'routes-' + String(revision), zoom: 11, generation: 1 }]
						})
					);
				if (url.endsWith('routes-1/11/761/541.bin')) {
					started.resolve(undefined);
					return delayed.promise;
				}
				if (url.endsWith('routes-2/11/761/541.bin')) fresh++;
				return Promise.resolve(
					new Response(null, { status: url.includes('routes-1/') && revision === 2 ? 410 : 204 })
				);
			}
		});
		const tiles = new RouteTiles(source, inflateRaw, () => source.archive('routes'));
		const first = tiles.tile(tile, signal);
		await started.promise;
		now = 61000;
		revision = 2;
		expect((await tiles.tile({ ...tile, x: tile.x + 30 }, signal)).archive).toBe('routes-2');
		delayed.resolve(new Response(file));
		const latest = await first;
		expect(latest).toMatchObject({ archive: 'routes-2', partial: false });
		expect(new TextDecoder().decode(latest.data)).not.toContain('Sentiero Ovest');
		expect(await tiles.tile(tile, signal)).toEqual(latest);
		expect(fresh).toBe(1);
	});
	it('leaves a gap when the archive changes again during the retry', async () => {
		let revision = 0;
		const tiles = new RouteTiles(new InMemorySquareSource(), inflateRaw, () => String(revision++));
		expect((await tiles.tile(tile, signal)).partial).toBe(true);
		expect(revision).toBe(5);
	});
});
