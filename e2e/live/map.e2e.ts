//
// The one suite that draws the real map, against tiles.openhikes.app:
// `npm run test:e2e:live`, run by hand after changing the MapLibre adapter or
// the style. Every other suite runs on the sketch map with the network shut.
//

import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const WALK_ID = 'thumseeWalkFixture0001';
const WALK = readFileSync(
	path.join(import.meta.dirname, '../../src/lib/hikes/fixtures/thumsee-walk.share.json'),
	'utf8'
);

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
	await page.route(`**/api/hikes/${WALK_ID}`, (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: WALK })
	);

	await page.goto(`/${WALK_ID}`);

	await expect(page.getByRole('heading', { name: 'Thumsee Loop', level: 1 })).toBeVisible();
	await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
	await expect(page.getByRole('img', { name: 'Start and finish' })).toBeVisible();
	await expect(page.getByRole('img', { name: 'Bench' })).toBeVisible();
	await expect(page.getByText(/OpenStreetMap contributors/)).toBeAttached();
	await expect.poll(() => requested.some((url) => url.endsWith('.mvt'))).toBe(true);
	const hosts = new Set(requested.map((url) => new URL(url).hostname));
	expect([...hosts].sort()).toEqual(['localhost', 'tiles.openhikes.app']);
	expect(problems).toEqual([]);
});
