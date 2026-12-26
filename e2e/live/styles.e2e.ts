import { expect, test, type Page } from '@playwright/test';
import { openHike } from '../support/app.ts';
import { stubServices } from './services.ts';

test.beforeEach(stubServices);
test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', colorScheme: 'light' });

async function select(page: Page, name: string) {
	const modes = page.getByRole('button', { name: 'Map Modes' });
	await modes.press('Enter');
	await page.getByRole('radio', { name, exact: true }).check();
	await page.keyboard.press('Escape');
	await expect(modes).toBeFocused();
}

// A patch of woods inside Thumsee Loop. Count both the flat palette
// and the variation from the terrain image. A tint alone cannot pass.
async function woods(page: Page) {
	const shot = await page.screenshot({
		clip: { x: 600, y: 346, width: 255, height: 90 },
		scale: 'css'
	});
	return page.evaluate(async (data) => {
		const image = new Image();
		image.src = 'data:image/png;base64,' + data;
		await image.decode();
		const canvas = document.createElement('canvas');
		canvas.width = image.width;
		canvas.height = image.height;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Canvas unavailable');
		ctx.drawImage(image, 0, 0);
		const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
		const result = { light: 0, dark: 0, terrain: 0, terrainDark: 0, carto: 0 };
		function countForest(green: number) {
			if (green === 209) result.light++;
			else if (green === 52) result.dark++;
			else if (green > 130 && green !== 228) result.terrain++;
			else if (green > 28 && green < 80) result.terrainDark++;
		}
		for (let i = 0; i < pixels.length; i += 4) {
			const red = Number(pixels[i]);
			const green = Number(pixels[i + 1]);
			const blue = Number(pixels[i + 2]);
			if (red === 81 && green === 69 && blue === 189) result.carto++;
			if (green - red >= 10 && green - blue >= 8) countForest(green);
		}
		return result;
	}, shot.toString('base64'));
}

async function expectWoods(page: Page, mode: keyof Awaited<ReturnType<typeof woods>>) {
	const minimum = mode === 'terrain' || mode === 'terrainDark' ? 10000 : 15000;
	await expect
		.poll(async () => (await woods(page))[mode], { timeout: 20000 })
		.toBeGreaterThan(minimum);
}

// A solid violet tile makes it easy to tell the mock raster from the
// OpenHikes vector map, without asking the OSM Foundation for anything.
async function mockCarto(page: Page) {
	const png = await page.evaluate(() => {
		const canvas = document.createElement('canvas');
		canvas.height = canvas.width = 256;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Canvas unavailable');
		ctx.fillStyle = '#5145bd';
		ctx.fillRect(0, 0, 256, 256);
		return canvas.toDataURL();
	});
	const body = Buffer.from(png.slice(png.indexOf(',') + 1), 'base64');
	const requests: { url: string; referrer: string | undefined }[] = [];
	await page.context().route('https://tile.openstreetmap.org/**', (route) => {
		const request = route.request();
		requests.push({ url: request.url(), referrer: request.headers().referer });
		return route.fulfill({
			body,
			contentType: 'image/png',
			headers: { 'access-control-allow-origin': '*' }
		});
	});
	return requests;
}

test('the two terrain maps shade the same ground, keeping the view and the hike intact', async ({
	page
}) => {
	test.setTimeout(90000);
	const problems: string[] = [];
	const heights: string[] = [];
	const carto = await mockCarto(page);
	page.on('pageerror', (error) => problems.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error') problems.push(message.text());
	});
	page.context().on('request', (request) => {
		if (request.url().includes('/elevation-')) heights.push(request.url());
	});
	await openHike(page);
	const start = page.getByRole('img', { name: 'Start and finish' });
	await expectWoods(page, 'light');
	const initial = await start.boundingBox();
	await select(page, 'OpenHikes Dark');
	await expectWoods(page, 'dark');
	expect(heights).toEqual([]);
	await select(page, 'OpenHikes Terrain Dark');
	await expectWoods(page, 'terrainDark');
	await expect(page.getByRole('link', { name: '© Copernicus DEM' })).toBeVisible();
	expect(heights.length).toBeGreaterThan(0);
	await select(page, 'OpenHikes Terrain');
	await expectWoods(page, 'terrain');
	expect(await start.boundingBox()).toEqual(initial);
	await page.emulateMedia({ colorScheme: 'dark' });
	await expectWoods(page, 'terrainDark');
	await select(page, 'OpenHikes');
	await expectWoods(page, 'light');
	await expect(page.getByRole('link', { name: '© Copernicus DEM' })).toHaveCount(0);
	expect(await start.boundingBox()).toEqual(initial);
	expect(carto).toEqual([]);
	expect(problems).toEqual([]);
});

test('only selecting OSM Carto requests Standard tiles, with the origin alone and persistent credit', async ({
	page
}) => {
	test.setTimeout(60000);
	const requests = await mockCarto(page);
	await openHike(page);
	await expectWoods(page, 'light');
	const modes = page.getByRole('button', { name: 'Map Modes' });
	await modes.click();
	const choice = page.getByRole('radio', { name: 'OSM Carto' });
	await expect(choice).toBeVisible();
	expect(requests).toEqual([]);
	await choice.check();
	await page.keyboard.press('Escape');
	await expectWoods(page, 'carto');
	const credit = page.getByRole('link', { name: '© OpenStreetMap contributors' });
	await expect(credit).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
	await page.mouse.move(800, 460);
	await page.mouse.down();
	await page.mouse.move(680, 460, { steps: 5 });
	await page.mouse.up();
	await expect(credit).toBeVisible();
	await page.getByRole('button', { name: 'Zoom in' }).click();
	const scale = page.getByRole('img', { name: /^Map scale,/ });
	await expectWoods(page, 'carto');
	await select(page, 'OpenHikes Dark');
	await expect(page.getByRole('link', { name: /ESA WorldCover/ })).toBeVisible();
	const count = requests.length;
	expect(count).toBeGreaterThan(0);
	for (const request of requests) {
		expect(request.url).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
		expect(request.referrer).toBe(new URL(page.url()).origin + '/');
	}
	const previous = await scale.textContent();
	await page.getByRole('button', { name: 'Zoom out' }).click();
	await expect(scale).not.toHaveText(previous ?? '');
	await expect(page.getByRole('img', { name: 'Start and finish' })).toBeVisible();
	expect(requests).toHaveLength(count);
});
