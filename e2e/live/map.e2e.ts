//
// The one suite that draws the real map, against tiles.openhikes.app:
// `npm run test:e2e:live`, run by hand after changing the MapLibre adapter or
// the style. Every other suite runs on the sketch map with the network shut.
//

import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { hasMapColors } from './map-colors.ts';
import { serveTileServer } from '../support/tiles.ts';
import { snapshot } from '#lib/hikes/weather.fixtures.ts';

// Only the map is live. The static preview has no weather Worker.
test.beforeEach(async ({ page }) => {
	await page.route('**/api/photos', (r) => r.fulfill({ json: { photos: [] } }));
	await page.route('**/api/places/*', (r) => r.fulfill({ json: { article: null, photo: null } }));
	await page.route('**/api/search/square', (route) => route.fulfill({ json: [] }));
	await page.route('**/api/weather', (route) => route.fulfill({ json: snapshot() }));
});

const WALK_ID = 'thumseeWalkFixture0001';
const WALK = readFileSync(
	path.join(import.meta.dirname, '../../src/lib/hikes/fixtures/thumsee-walk.share.json'),
	'utf8'
);
const TILE_SERVER = 'https://tiles.openhikes.app';
/** What the tile server sends with everything, so the page may read it. */
const CROSS_ORIGIN = { 'access-control-allow-origin': '*' };

/**
 * How many pixels of the page are drawn in the app's orange, #FF9500, give
 * or take: the stretch an edit works on, which nothing on the map is drawn in.
 */
async function orangePixels(page: Page): Promise<number> {
	const shot = (await page.screenshot()).toString('base64');
	return page.evaluate(async (data) => {
		const image = new Image();
		image.src = `data:image/png;base64,${data}`;
		await image.decode();
		const canvas = document.createElement('canvas');
		[canvas.width, canvas.height] = [image.width, image.height];
		const context = canvas.getContext('2d');
		if (context === null) return 0;
		context.drawImage(image, 0, 0);
		const pixels = context.getImageData(0, 0, image.width, image.height).data;
		let count = 0;
		for (let index = 0; index < pixels.length; index += 4) {
			const [red = 0, green = 0, blue = 0] = pixels.subarray(index, index + 3);
			if (red > 230 && green > 125 && green < 175 && blue < 40) count += 1;
		}
		return count;
	}, shot);
}

/** Where the middle of `locator` is on the page, to the pixel. */
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
	const box = await locator.boundingBox();
	if (box === null) throw new Error('It is not on the page.');
	return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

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
	// The hiking route worker reads its own square manifest. Only the
	// page reads the basemap manifest, once initially and once on retirement.
	expect(
		await page.evaluate(
			(server) => performance.getEntriesByName(server + '/manifest.json').length,
			TILE_SERVER
		)
	).toBe(2);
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
	// MapLibre can reframe both pins while the first tiles draw. Keep the
	// positions we saw stand still, before Start Over removes the pins.
	const points: { x: number; y: number }[] = [];
	let last = '';
	await expect
		.poll(
			async () => {
				const [from, to] = await Promise.all([start.boundingBox(), destination.boundingBox()]);
				if (from === null || to === null) {
					last = '';
					return false;
				}
				const boxes = JSON.stringify([from, to]);
				if (last !== boxes) {
					last = boxes;
					return false;
				}
				for (const box of [from, to]) {
					points.push({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
				}
				return true;
			},
			{ timeout: 20_000 }
		)
		.toBe(true);
	await page.getByRole('button', { name: 'Start Over' }).click();
	await expect(start).toHaveCount(0);

	for (const { x, y } of points) await page.mouse.click(x, y);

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

test('edits a shared hike on the OpenHikes map: a handle dragged along it, a stretch along the trails', async ({
	page
}) => {
	const problems: string[] = [];
	const requested: string[] = [];
	page.on('pageerror', (error) => problems.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error') problems.push(message.text());
	});
	page.context().on('request', (request) => requested.push(request.url()));
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await serveWalk(page);

	await page.goto(`/${WALK_ID}/edit`);

	await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();
	// The real map, with the editor's lines drawn into it: not the sketch it falls back on.
	await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
	const handle = page.getByRole('button', { name: 'End handle on the map' });
	await expect(handle).toBeVisible();
	const end = page.getByRole('slider', { name: 'End of route' });
	await expect(end).toHaveAttribute('aria-valuetext', '5.3 kilometres');
	const box = await handle.boundingBox();
	if (box === null) throw new Error('The end handle is not on the map.');
	const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x - 20, y + 30, { steps: 5 });
	await page.mouse.move(x - 40, y + 60, { steps: 5 });
	await page.mouse.up();

	await expect(end).not.toHaveAttribute('aria-valuetext', '5.3 kilometres');
	// An arrow key steps the handle along the line, and the handle keeps the keyboard.
	const dragged = (await end.getAttribute('aria-valuenow')) ?? '';
	await handle.focus();
	await page.keyboard.press('ArrowLeft');
	await expect(end).not.toHaveAttribute('aria-valuenow', dragged);
	await expect(handle).toBeFocused();

	// A handle let go where its cut cannot go, behind the start, stands on the start again.
	const startHandle = page.getByRole('button', { name: 'Start handle on the map' });
	const start = page.getByRole('slider', { name: 'Start of route' });
	const atStart = await centerOf(startHandle);
	await start.press('ArrowRight');
	await expect.poll(() => centerOf(startHandle)).not.toEqual(atStart);
	await start.press('Home');
	await expect.poll(() => centerOf(startHandle)).toEqual(atStart);
	// The walk turns west from its easternmost point. Drag out to the east,
	// clear of the returning leg even when the map controls change the scale.
	const behind = { x: atStart.x + 15, y: atStart.y };
	await page.mouse.move(atStart.x, atStart.y);
	await page.mouse.down();
	await page.mouse.move(behind.x, behind.y, { steps: 5 });
	await expect.poll(async () => (await centerOf(startHandle)).x).toBeGreaterThan(atStart.x + 5);
	await page.mouse.up();
	await expect(start).toHaveAttribute('aria-valuetext', '0 metres');
	await expect.poll(() => centerOf(startHandle)).toEqual(atStart);

	const orangeBefore = await orangePixels(page);
	await page.getByRole('button', { name: 'Change a Stretch' }).click();
	await page.getByRole('slider', { name: 'Start of stretch' }).press('Home');
	const stretchEnd = page.getByRole('slider', { name: 'End of stretch' });
	await stretchEnd.press('Home');
	for (let press = 0; press < 3; press++) await stretchEnd.press('PageUp');
	// The stretch picked out, in orange dashes on the map: a layer MapLibre would drop unseen if it were wrong.
	await expect.poll(() => orangePixels(page)).toBeGreaterThan(orangeBefore + 400);
	await page.getByRole('button', { name: 'Follow Trails' }).click();

	await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled({ timeout: 30_000 });
	const hosts = new Set(requested.map((url) => new URL(url).hostname));
	expect([...hosts].sort()).toEqual(['localhost', 'tiles.openhikes.app']);
	expect(problems).toEqual([]);
});

test('zooms around a fix on the visible map and returns to the hike', async ({ page, context }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await context.grantPermissions(['geolocation']);
	await context.setGeolocation({ latitude: 47.77, longitude: 12.9, accuracy: 35 });
	await serveWalk(page);
	await page.goto(`/${WALK_ID}`);
	await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
	const start = page.getByRole('img', { name: 'Start and finish' });
	await expect(start).toBeInViewport();
	const dot = page.getByRole('img', { name: 'My Location, accurate to 35 metres' });
	const scale = page.getByRole('img', { name: /^Map scale,/ });
	await page.getByRole('button', { name: 'My Location' }).click();
	await expect(dot).toBeInViewport();
	await expect(start).not.toBeInViewport();
	const before = await centerOf(dot);
	const label = await scale.innerText();
	await page.getByText(/^Units ·/).press('Enter');
	const roads = page.getByRole('combobox', { name: 'Distance, elevation and wind' });
	await roads.selectOption('us');
	await expect(scale).toHaveText(/(mi|ft)\s*$/);
	await expect(
		page.getByRole('img', { name: /My Location, accurate to .* feet/ })
	).toBeInViewport();
	await roads.selectOption('auto');
	await expect(scale).toHaveText(label);
	await page.getByRole('button', { name: 'Zoom in' }).press('Enter');
	await expect(scale).not.toHaveText(label);
	const after = await centerOf(dot);
	expect(Math.abs(after.x - before.x)).toBeLessThan(3);
	expect(Math.abs(after.y - before.y)).toBeLessThan(3);
	await page.getByRole('button', { name: 'Zoom out' }).click();
	await expect(scale).toHaveText(label);
	await page.getByRole('button', { name: 'Fit to Trail' }).click();
	await expect(start).toBeInViewport();
	await expect(dot).not.toBeInViewport();
});

test('updates scale at the exposed latitude when a zoomed map stays still', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/make');
	await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
	const zoom = page.getByRole('button', { name: 'Zoom out' });
	for (let step = 0; step < 4; step++) await zoom.click();
	const scale = page.getByRole('img', { name: /Map scale/ });
	const read = async () => [
		await scale.innerText(),
		(await scale.locator('div').boundingBox())?.width
	];
	const before = await read();
	const resize = page.getByRole('button', { name: 'Resize panel' });
	await resize.click();
	await expect(scale).toBeHidden();
	await resize.click();
	await expect(scale).toBeVisible();
	await expect.poll(read).not.toEqual(before);
});

test('shows a location above the sheet in a short narrow window and refuses polar fixes', async ({
	page,
	context
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 390, height: 400 });
	await context.grantPermissions(['geolocation']);
	await context.setGeolocation({ latitude: 47.77, longitude: 12.9, accuracy: 35 });
	await page.goto('/make');
	await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
	const locate = page.getByRole('button', { name: 'My Location' });
	await locate.click();
	const dot = page.getByRole('img', { name: /My Location/ });
	await expect(dot).toBeInViewport({ ratio: 1 });
	expect((await centerOf(dot)).y).toBeLessThan(
		(await page.getByRole('main').boundingBox())?.y ?? 0
	);
	await context.setGeolocation({ latitude: 85.1, longitude: 12.9, accuracy: 35 });
	await locate.click();
	await expect(page.getByRole('alert')).toContainText('beyond the northern or southern edge');
	await expect(dot).toHaveCount(0);
});

test('shows nearby waymarked trails and searches only after the camera settles and the hiker asks', async ({
	page
}) => {
	const searches: string[] = [];
	page.on('request', (request) => {
		if (request.url().startsWith(TILE_SERVER + '/trails-')) searches.push(request.url());
	});
	await page.goto('/trails');
	const row = page.getByRole('listitem').first().getByRole('button');
	await expect(row).toBeVisible({ timeout: 20000 });
	const asked = searches.length;
	expect(asked).toBeGreaterThan(0);
	const map = page.locator('canvas.maplibregl-canvas');
	await map.press('ArrowRight');
	const search = page.getByRole('button', { name: 'Search This Area' });
	await expect(search).toBeEnabled({ timeout: 20_000 });
	expect(searches).toHaveLength(asked);
	// A trip back to the test process between checking the button and
	// pressing it can outlast the zoom. Press on the very change to disabled.
	await page.mouse.move(900, 300);
	const attempt = await search.evaluateHandle((button: HTMLButtonElement) => {
		const pressed = new Promise<void>((resolve) => {
			const observer = new MutationObserver(() => {
				if (button.getAttribute('aria-disabled') !== 'true') return;
				observer.disconnect();
				button.click();
				resolve();
			});
			observer.observe(button, { attributes: true, attributeFilter: ['aria-disabled'] });
		});
		return { pressed };
	});
	await page.mouse.wheel(0, 400);
	await attempt.evaluate(({ pressed }) => pressed);
	await attempt.dispose();
	await expect(search).toBeEnabled({ timeout: 20_000 });
	expect(searches).toHaveLength(asked);
	await search.click();
	await expect(row).toBeVisible({ timeout: 20000 });
	await row.click();
	await expect(page.getByRole('link', { name: 'View on OpenStreetMap' })).toBeVisible();
});

// A rendered local line in the uncovered part of the window. Use it
// as the click target too, so a response alone cannot pass this test.
async function localRoute(page: Page) {
	const shot = await page.screenshot({ scale: 'css' });
	return page.evaluate(async (data) => {
		const image = new Image();
		image.src = 'data:image/png;base64,' + data;
		await image.decode();
		const canvas = document.createElement('canvas');
		canvas.width = image.width;
		canvas.height = image.height;
		const context = canvas.getContext('2d');
		if (!context) return null;
		context.drawImage(image, 0, 0);
		const pixels = context.getImageData(0, 0, image.width, image.height).data;
		for (let y = 100; y < image.height - 100; y++) {
			for (let x = 510; x < image.width - 100; x++) {
				const i = (y * image.width + x) * 4;
				if (pixels[i] === 0 && pixels[i + 1] === 102 && pixels[i + 2] === 102) return { x, y };
			}
		}
		return null;
	}, shot.toString('base64'));
}

test('reads rendered hiking routes and switches them off and on with the keyboard', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await serveWalk(page);
	// Keep the selected route card open even for a day hike.
	await page
		.context()
		.route(TILE_SERVER + '/trails-*/**', (route) =>
			route.fulfill({ status: 204, headers: CROSS_ORIGIN })
		);
	await page.goto('/' + WALK_ID);
	await expect(page.getByRole('img', { name: 'Start and finish' })).toBeVisible();
	// The docked chart covers the nearest local route at the walk’s opening scale.
	await page.getByRole('button', { name: 'Zoom out' }).click();
	await expect.poll(() => localRoute(page), { timeout: 30000 }).not.toBeNull();
	const point = await localRoute(page);
	if (!point) throw new Error('No local hiking route on the map.');
	await page.mouse.click(point.x, point.y);
	const card = page.getByRole('dialog');
	await expect(card).toContainText(/hiking route|Choose a route/);
	await page.keyboard.press('Escape');
	await expect(page.locator('canvas.maplibregl-canvas')).toBeFocused();
	const modes = page.getByRole('button', { name: 'Map Modes' });
	const toggle = page.getByRole('switch', { name: 'Hiking Routes' });
	await modes.press('Enter');
	await expect(card).toContainText('Waymarked Trails');
	await expect(toggle).toBeChecked();
	await toggle.press('Space');
	await expect(toggle).not.toBeChecked();
	await page.keyboard.press('Escape');
	await expect(modes).toBeFocused();
	await expect.poll(() => localRoute(page)).toBeNull();
	await modes.press('Enter');
	await toggle.press('Space');
	await page.keyboard.press('Escape');
	await expect.poll(() => localRoute(page), { timeout: 30000 }).not.toBeNull();
});

test('Draw captures a line on MapLibre without taking over wheel zoom', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/make');
	await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
	const draw = page.getByRole('switch', { name: 'Draw', exact: true });
	await draw.click();
	const x = (page.viewportSize()?.width ?? 0) * 0.6;
	await page.mouse.move(x, 100);
	await page.mouse.down();
	await page.mouse.move(x + 65, 190, { steps: 10 });
	await page.mouse.move(x - 40, 210, { steps: 10 });
	await page.mouse.up();
	await expect(page).toHaveURL(/#2\./);
	await expect(page.getByRole('button', { name: /^Stop \d+/ })).toHaveCount(3);
	const pin = page.getByRole('button', { name: 'Stop 1, Start' });
	const xOfStart = async () => Number((await pin.boundingBox())?.x);
	const before = await xOfStart();
	await page.mouse.move(x + 55, 120);
	await page.mouse.wheel(0, -400);
	await expect.poll(xOfStart).toBeLessThan(before - 5);
	await expect(page.getByRole('button', { name: /^Stop \d+/ })).toHaveCount(3);
});

test('repaints the same camera, forest, water and shaded hike in both appearances', async ({
	page
}) => {
	test.slow();
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
	await serveWalk(page);
	await page.goto('/' + WALK_ID);
	const start = page.getByRole('img', { name: 'Start and finish' });
	await expect(start).toHaveCSS('background-color', 'rgb(68, 238, 110)');
	const night = [0x1b3423, 0x215275, 0x30d158];
	const day = [0xadd19e, 0xaad3df, 0x34c759];
	await expect.poll(() => hasMapColors(page, night), { timeout: 30000 }).toBe(true);
	await page.getByRole('button', { name: 'Zoom out' }).click();
	const camera = await centerOf(start);
	const modes = page.getByRole('button', { name: 'Map Modes' });
	await modes.press('Enter');
	await page.getByRole('radio', { name: 'Automatic' }).press('ArrowRight');
	await page.keyboard.press('Escape');
	await expect(start).toHaveCSS('background-color', 'rgb(27, 127, 59)');
	await expect.poll(() => hasMapColors(page, day), { timeout: 30000 }).toBe(true);
	expect(await centerOf(start)).toEqual(camera);
	await modes.press('Enter');
	await page.getByRole('radio', { name: 'Light' }).press('ArrowLeft');
	await page.keyboard.press('Escape');
	await expect.poll(() => hasMapColors(page, night), { timeout: 30000 }).toBe(true);
	expect(await centerOf(start)).toEqual(camera);
	expect(errors).toEqual([]);
});

test('the panned list keeps its exposed center across a wide trail preview', async ({
	page,
	context
}) => {
	await serveTileServer(context);
	await page.setViewportSize({ width: 1680, height: 960 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await context.grantPermissions(['geolocation']);
	await context.setGeolocation({ latitude: 49.3, longitude: 8.31, accuracy: 35 });
	await page.goto('/trails');
	const row = page.getByRole('listitem').first().getByRole('button');
	await expect(row).toBeVisible();
	await page.getByRole('button', { name: 'My Location' }).click();
	const dot = page.getByRole('img', { name: /My Location/ });
	await expect(dot).toBeInViewport();
	const initial = await centerOf(dot);
	await page.locator('canvas.maplibregl-canvas').press('Shift+ArrowLeft');
	await expect.poll(async () => (await centerOf(dot)).x).toBeGreaterThan(initial.x);
	await expect(page.getByRole('button', { name: 'Search This Area' })).toBeEnabled();
	const before = await centerOf(dot);
	await row.press('Enter');
	await expect(page.getByRole('complementary', { name: 'Trail results' })).toBeVisible();
	await expect(page.getByRole('slider', { name: 'Position along the trail' })).toBeVisible();
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(row).toBeFocused();
	await expect.poll(() => centerOf(dot)).toEqual(before);
	await row.press('Enter');
	await expect(page.getByRole('complementary', { name: 'Trail results' })).toBeVisible();
	await page.setViewportSize({ width: 1280, height: 960 });
	await expect(page.getByRole('complementary', { name: 'Trail results' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(row).toBeFocused();
	await expect.poll(() => centerOf(dot)).toEqual({ ...before, x: before.x - 200 });
});
