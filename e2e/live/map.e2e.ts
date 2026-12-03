//
// The one suite that draws the real map, against tiles.openhikes.app:
// `npm run test:e2e:live`, run by hand after changing the MapLibre adapter or
// the style. Every other suite runs on the sketch map with the network shut.
//

import { expect, test, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const WALK_ID = 'thumseeWalkFixture0001';
const WALK = readFileSync(
	path.join(import.meta.dirname, '../../src/lib/hikes/fixtures/thumsee-walk.share.json'),
	'utf8'
);
const TILE_SERVER = 'https://tiles.openhikes.app';
/** What the tile server sends with everything, so the page may read it. */
const CROSS_ORIGIN = { 'access-control-allow-origin': '*' };

async function serveWalk(page: Page): Promise<void> {
	await page.route(`**/api/hikes/${WALK_ID}`, (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: WALK })
	);
}

test('draws a shared hike on the OpenHikes map, from the tile server and this site alone', async ({
	page
}) => {
	const problems: string[] = [];
	const requested: string[] = [];
	page.on('pageerror', (error) => problems.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error') problems.push(message.text());
	});
	// The map's worker asks for the tiles, which the page's own timing never sees; these events do.
	page.context().on('request', (request) => requested.push(request.url()));
	await serveWalk(page);

	await page.goto(`/${WALK_ID}`);

	await expect(page.getByRole('heading', { name: 'Thumsee Loop', level: 1 })).toBeVisible();
	await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
	await expect(page.getByRole('img', { name: 'Start and finish' })).toBeVisible();
	await expect(page.getByRole('img', { name: 'Bench' })).toBeVisible();
	await expect(page.getByRole('link', { name: '© OpenStreetMap contributors' })).toHaveAttribute(
		'href',
		'https://www.openstreetmap.org/copyright'
	);
	await expect.poll(() => requested.some((url) => url.endsWith('.mvt'))).toBe(true);
	const hosts = new Set(requested.map((url) => new URL(url).hostname));
	expect([...hosts].sort()).toEqual(['localhost', 'tiles.openhikes.app']);
	expect(problems).toEqual([]);
});

test('draws the hike while the map’s tiles are still on their way', async ({ page }) => {
	const held: Route[] = [];
	await page.context().route(`${TILE_SERVER}/*/*/*/*.mvt`, (route) => {
		held.push(route);
	});
	await serveWalk(page);

	await page.goto(`/${WALK_ID}`);

	await expect.poll(() => held.length).toBeGreaterThan(0);
	await expect(page.getByRole('img', { name: 'Start and finish' })).toBeVisible();
	await page.context().unrouteAll({ behavior: 'ignoreErrors' });
});

test('moves to the archives the manifest names when the first it was given are already retired', async ({
	page
}) => {
	const requested: string[] = [];
	page.context().on('request', (request) => requested.push(request.url()));
	let manifests = 0;
	await page.context().route(`${TILE_SERVER}/manifest.json`, async (route) => {
		manifests += 1;
		if (manifests > 1) return route.continue();
		return route.fulfill({
			headers: CROSS_ORIGIN,
			json: {
				version: 1,
				basemaps: [{ name: 'planet-retired', schema: 4, maximumZoom: 15 }],
				extras: [{ name: 'extras-retired', generation: 2, minimumZoom: 4 }]
			}
		});
	});
	await page
		.context()
		.route(`${TILE_SERVER}/*-retired/**`, (route) =>
			route.fulfill({ status: 410, headers: CROSS_ORIGIN, body: 'No such archive' })
		);

	// The welcome map frames nothing new once it stands, so only its first tiles can tell it.
	await page.goto('/');

	await expect
		.poll(() => requested.some((url) => /\/planet-\d{8}\/\d+\/\d+\/\d+\.mvt$/.test(url)))
		.toBe(true);
	expect(manifests).toBe(2);
});

test('keeps the hike in view when the window narrows from a desktop’s to a phone’s', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await serveWalk(page);
	await page.goto(`/${WALK_ID}`);
	const pin = page.getByRole('img', { name: 'Start and finish' });
	await expect(pin).toBeInViewport();

	await page.setViewportSize({ width: 393, height: 800 });

	// In the window's width, and on the map that is left above the sheet.
	const sheet = page.getByRole('main');
	await expect
		.poll(async () => {
			const [box, sheetBox] = await Promise.all([pin.boundingBox(), sheet.boundingBox()]);
			if (box === null || sheetBox === null) return false;
			return (
				box.x >= 0 && box.x + box.width <= 393 && box.y >= 0 && box.y + box.height <= sheetBox.y
			);
		})
		.toBe(true);
});

test('routes a leg clicked onto the OpenHikes map along the paths under it', async ({ page }) => {
	const requested: string[] = [];
	page.context().on('request', (request) => requested.push(request.url()));
	// Framed without flying there, so the map stands still the moment it is framed.
	await page.emulateMedia({ reducedMotion: 'reduce' });
	// Two stops along the golden walk, to frame the map on them; then put down again by clicking.
	await page.goto('/make#1..opsg7CojpxY4-Jn1e');
	const start = page.getByRole('button', { name: 'Stop 1, Start' });
	const destination = page.getByRole('button', { name: 'Stop 2, Destination' });
	await expect(destination).toBeVisible();
	// The map may still frame them again inside the panel: wait until the pins stand still.
	let last = '';
	await expect
		.poll(async () => {
			const boxes = JSON.stringify([await start.boundingBox(), await destination.boundingBox()]);
			const isStill = boxes === last;
			last = boxes;
			return isStill;
		})
		.toBe(true);
	const points = await Promise.all([start.boundingBox(), destination.boundingBox()]);
	await page.getByRole('button', { name: 'Start Over' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Start Over' }).click();
	await expect(start).toHaveCount(0);

	for (const box of points) {
		if (box !== null) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	}

	await expect(destination).toBeVisible();
	// The climb is measured once no leg is waiting for its path: distance, ascent and descent.
	await expect(page.getByRole('definition')).toHaveCount(3, { timeout: 30_000 });
	await expect(page.getByRole('button', { name: 'Try Again' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Download GPX' }).click();
	const downloading = page.waitForEvent('download');
	await page.getByRole('dialog').getByRole('button', { name: 'Download' }).click();
	const contents = await readFile(await (await downloading).path(), 'utf8');
	// A leg along the paths, not the straight line between two clicks.
	expect(contents.match(/<trkpt /g)?.length ?? 0).toBeGreaterThan(20);
	const hosts = new Set(requested.map((url) => new URL(url).hostname));
	expect([...hosts].sort()).toEqual(['localhost', 'tiles.openhikes.app']);
});
