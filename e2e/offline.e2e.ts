import { fromGeojsonVt } from '@maplibre/vt-pbf';
import { hasMapColors } from './live/map-colors.ts';
import { GROUND } from '#lib/map/style/carto-palette.ts';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { walk } from '#lib/library/library.fixtures.ts';
import { TILE_SERVER } from '#lib/tiles/tile-manifest.ts';
import { savedHikes } from './support/saved-hikes.ts';
import { expect, openHike, serveHike, test, WALK } from './support/app.ts';
import { hikeLine } from './support/map.ts';
import type { Page } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });
async function controlled(page: Page) {
	await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

test('My Hikes and its map reopen with the network cut and no private cache key', async ({
	page,
	context
}) => {
	const hike = walk('private.gpx');
	const tileBody = Buffer.from(
		fromGeojsonVt(
			{
				earth: {
					features: [
						{
							type: 3,
							tags: { kind: 'earth' },
							geometry: [
								[
									[0, 0],
									[4096, 0],
									[4096, 4096],
									[0, 4096],
									[0, 0]
								]
							]
						}
					]
				}
			},
			{ extent: 4096, version: 2 }
		)
	);
	const headers = { 'access-control-allow-origin': '*' };
	const manifest = {
		version: 1,
		revision: 1,
		basemaps: [{ name: 'planet-1', maximumZoom: 15, schema: 4 }],
		routing: [{ name: 'routing', generation: 1, zoom: 12 }],
		elevation: [{ name: 'elevation', generation: 1, zoom: 12 }]
	};
	await context.route(TILE_SERVER + '/**', (route) => {
		const path = new URL(route.request().url()).pathname;
		return path === '/manifest.json'
			? route.fulfill({ headers, json: manifest })
			: path.endsWith('.mvt')
				? route.fulfill({ headers, body: tileBody })
				: route.fulfill({ headers, status: 204 });
	});
	await savedHikes(page, [hike]);
	await controlled(page);
	const link = page.getByRole('link', { name: /Thumsee Loop/ });
	await link.click();
	const keep = page.getByRole('button', { name: 'Keep Map for This Hike' });
	await expect(keep).toBeEnabled();
	await keep.press('Enter');
	await expect(page.getByText('Map saved in this browser.')).toBeVisible();
	const address = page.url();
	await context.route(TILE_SERVER + '/**', (route) => route.abort());
	await context.setOffline(true);
	await page.goto('/hikes');
	await page.reload();
	await link.click();
	await expect(page.getByRole('heading', { name: hike.title })).toBeVisible();
	if (process.env.E2E_OFFLINE_MAP === '1') {
		await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
		await expect.poll(() => hasMapColors(page, [parseInt(GROUND.land.slice(1), 16)])).toBe(true);
	} else await expect(hikeLine(page).first()).toBeVisible();
	await expect(page.getByRole('slider').first()).toBeVisible();
	await page.reload();
	await expect(page.getByText(/This map uses/)).toBeVisible();
	const tile = () =>
		page.evaluate(
			async (origin) => [
				...new Uint8Array(await (await fetch(origin + '/planet-2/0/0/0.mvt')).arrayBuffer())
			],
			TILE_SERVER
		);
	expect(await tile()).toEqual([...tileBody]);
	const keys = await page.evaluate(async () =>
		Promise.all(
			(await caches.keys()).map(async (key) =>
				(await (await caches.open(key)).keys()).map((request) => request.url)
			)
		)
	);
	expect(keys.flat()).not.toContain(address);
	expect(keys.flat().every((url) => !url.includes('private.gpx') && !url.includes('/api/'))).toBe(
		true
	);
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Undo Delete' })).toBeVisible();
	await expect(tile()).rejects.toThrow();
	await page.goto('/make#bad');
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('Back after losing the network cannot reopen a shared hike', async ({ page }) => {
	await openHike(page);
	await controlled(page);
	await page.getByRole('link', { name: 'Edit Route' }).click();
	await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();
	await page.route('**/api/hikes/*', (route) => route.abort());
	await page.goBack();
	await expect(page.getByRole('heading', { name: 'Hike Not Loaded' })).toBeVisible();
	await page.unroute('**/api/hikes/*');
	await serveHike(page, WALK.id, 404, '{}');
	await page.getByRole('button', { name: 'Try Again' }).click();
	await expect(page.getByRole('heading', { name: 'Hike Not Found' })).toBeVisible();
	expect(
		await page.evaluate(
			async (id) => [!!(await caches.match('/' + id)), !!(await caches.match('/api/hikes/' + id))],
			WALK.id
		)
	).toEqual([false, false]);
});

for (const stopped of [true, false]) {
	test(
		'rechecks the same editor on hash history when ' + (stopped ? 'withdrawn' : 'offline'),
		async ({ page }) => {
			await serveHike(page, WALK.id, 200, WALK.text);
			await page.goto('/' + WALK.id + '/edit');
			await controlled(page);
			const end = page.getByRole('slider', { name: 'End of route', exact: true });
			await end.press('PageDown');
			await expect(page).toHaveURL(/#1\./);
			const cut = new URL(page.url()).hash.slice(1);
			await end.press('PageDown');
			await expect(end).toHaveAttribute('aria-valuetext', '4.2 kilometres');
			await page.evaluate((hash) => {
				location.hash = hash;
			}, cut);
			await expect(end).toHaveAttribute('aria-valuetext', '4.7 kilometres');
			if (stopped) await serveHike(page, WALK.id, 404, '{}');
			else await page.route('**/api/hikes/*', (route) => route.abort());
			await page.goBack();
			await expect(
				page.getByRole('heading', { name: stopped ? 'Hike Not Found' : 'Hike Not Loaded' })
			).toBeVisible();
			await expect(end).toHaveCount(0);
		}
	);
}
// Serve three successive deployments from a private loopback origin.
// A browser's worker update check itself bypasses Playwright routing.
test('a failed install keeps the previous shell and a complete update preserves an old tab', async ({
	page,
	context
}) => {
	const source = readFileSync('build/service-worker.js', 'utf8');
	const version = /version:\s*["`]([0-9]+)/.exec(source)?.[1];
	if (!version) throw new Error('Missing build version');
	let generation = 1;
	let rollback = false;
	let advertised: string | undefined;
	const server = createServer((request, response) => {
		const path = request.url;
		const active = String(Number(version) + generation);
		response.setHeader('cache-control', 'no-store');
		if (path === '/_app/version.json') {
			response.setHeader('content-type', 'application/json');
			response.end(JSON.stringify({ version: advertised ?? active }));
		} else if (path === '/service-worker.js') {
			response.setHeader('content-type', 'text/javascript');
			response.end(
				source
					.replaceAll(version, active)
					.replaceAll('/icon-192.png', rollback ? '/unavailable.png' : '/icon-192.png')
					.replaceAll(/(?<!\/)_app\/immutable\//g, '_app/immutable/' + active + '/')
			);
		} else if (path === '/') {
			response.setHeader('content-type', 'text/html');
			response.end(
				'<h1>Release ' +
					String(generation) +
					'</h1><!--' +
					active +
					' ' +
					readFileSync('build/index.html', 'utf8')
						.replaceAll('_app/immutable/', '_app/immutable/' + active + '/')
						.split('\n')
						.filter((line) => line.includes('/entry/'))
						.join(' ') +
					'-->'
			);
		} else {
			response.setHeader('content-type', 'application/octet-stream');
			if (rollback || generation === 2 || (path?.startsWith('/_app/') && !path.includes(active)))
				response.statusCode = 404;
			response.end('asset ' + String(generation));
		}
	});
	server.listen(0, 'localhost');
	await once(server, 'listening');
	try {
		const address = server.address();
		if (!address || typeof address === 'string') throw new Error('Expected local test server');
		const origin = 'http://localhost:' + String(address.port);
		await page.goto(origin);
		await page.evaluate(async () => {
			await navigator.serviceWorker.register('/service-worker.js', { type: 'module' });
		});
		await controlled(page);
		const lazy = await page.evaluate(
			async () =>
				(await (await caches.open((await caches.keys())[0] ?? '')).keys()).find((req) =>
					req.url.includes('/nodes/')
				)?.url
		);
		if (!lazy) throw new Error('Missing lazy chunk');
		// The release number can reach this edge before the worker script.
		// Simulate interruption just after storing the HTML in an unmarked cache.
		advertised = String(Number(version) + 3);
		await page.evaluate(async (build) => {
			const candidate = await caches.open('openhikes-shell-' + build);
			await candidate.put(
				'/',
				new Response('<h1>Incomplete</h1>', { headers: { 'content-type': 'text/html' } })
			);
		}, advertised);
		await page.reload();
		await expect(page.getByRole('heading')).toHaveText('Release 1');
		advertised = undefined;
		generation = 2;

		await page.reload();
		await expect(page.getByRole('heading')).toHaveText('Release 1');
		await page.evaluate(() => {
			document.body.append(document.createElement('textarea'));
		});
		await page.getByRole('textbox').fill('Unfinished');
		generation = 3;

		const fresh = await context.newPage();
		await fresh.goto(origin + '/hikes');
		await expect(fresh.getByRole('heading')).toHaveText('Release 3');
		await expect(page.getByRole('textbox')).toHaveValue('Unfinished');
		// A broken rollback reuses the first release number with an absent asset.
		rollback = true;
		generation = 1;
		await fresh.reload();
		await expect(fresh.getByRole('heading')).toHaveText('Release 3');
		expect(await page.evaluate(async (url) => (await fetch(url)).text(), lazy)).toBe('asset 1');
	} finally {
		server.closeAllConnections();
		server.close();
	}
});
