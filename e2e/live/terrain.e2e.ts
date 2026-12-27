import { expect, test, type Page, type Locator } from '@playwright/test';
import { openHike, serveHike, WALK } from '../support/app.ts';
import { stubServices } from './services.ts';
test.beforeEach(stubServices);
test.beforeEach(async ({ page }) => {
	// The shaded bitmaps are 512 pixels, the ground tiles 256. Wait for
	// an actual DEM reply as well as a visible change to the map.
	await page.addInitScript(() => {
		window.Worker = class extends Worker {
			constructor(url: string | URL, options?: WorkerOptions) {
				super(url, options);
				this.addEventListener('message', ({ data }: MessageEvent<{ data?: unknown } | null>) => {
					if (data?.data instanceof ImageBitmap && data.data.width === 256)
						performance.mark('ground-ready');
				});
			}
		};
	});
});
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
	const box = await locator.boundingBox();
	if (box === null) throw new Error('It is not on the page.');
	return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}
async function showsTerrain(page: Page) {
	const shot = await page.screenshot({
		clip: { x: 510, y: 70, width: 670, height: 440 },
		scale: 'css'
	});
	return page.evaluate(async (data) => {
		const image = new Image();
		image.src = 'data:image/png;base64,' + data;
		await image.decode();
		const canvas = document.createElement('canvas');
		canvas.width = image.width;
		canvas.height = image.height;
		const context = canvas.getContext('2d');
		if (!context) return false;
		context.drawImage(image, 0, 0);
		const pixels = context.getImageData(0, 0, image.width, image.height).data;
		let letters = 0;
		let flat = 0;
		const unshaded = (r: number, g: number, b: number) => r === 207 && g === 228 && b === 195;
		const brown = (r: number, g: number, b: number) =>
			Math.abs(r - 102) < 30 && Math.abs(g - 72) < 30 && Math.abs(b - 43) < 30;
		const forest = (r: number, g: number, b: number) =>
			g - r >= 8 && g - r < 19 && g - b >= 15 && g - b <= 32;
		const greens = new Map<number, number>();
		for (let i = 0; i < pixels.length; i += 4) {
			const r = pixels[i] ?? 0,
				g = pixels[i + 1] ?? 0,
				b = pixels[i + 2] ?? 0;
			if (brown(r, g, b)) letters++;
			if (unshaded(r, g, b)) flat++;
			if (forest(r, g, b)) greens.set(g, 1 + (greens.get(g) ?? 0));
		}
		const shades = [...greens.values()].filter((count) => count > 200).length;
		// A plain map has tens of thousands of flat forest pixels. Edges
		// and place names alone add some shades and brown letters to it.
		return flat < 8000 && shades > 50 && letters > 20;
	}, shot.toString('base64'));
}
async function in3D(page: Page) {
	const modes = page.getByRole('button', { name: 'Map Modes' });
	await modes.press('Enter');
	await page.getByRole('radio', { name: 'OpenHikes Terrain', exact: true }).press('Space');
	await page.getByRole('switch', { name: '3D Terrain' }).press('Space');
	await page.keyboard.press('Escape');
	await page.waitForFunction(
		() => performance.getEntriesByName('ground-ready').length > 0,
		undefined,
		{ timeout: 45000 }
	);
}

test('3D rotates from the keyboard and leaves north up at the same camera', async ({ page }) => {
	test.setTimeout(120000);
	await page.setViewportSize({ width: 980, height: 660 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await openHike(page);
	const pin = page.getByRole('img', { name: 'Start and finish' });
	await expect(pin).toBeVisible();
	const before = await centerOf(pin);
	await in3D(page);
	await expect.poll(() => centerOf(pin), { timeout: 45000 }).not.toEqual(before);
	const tilted = await centerOf(pin);
	await page.locator('canvas.maplibregl-canvas').press('Shift+ArrowLeft');
	await expect
		.poll(async () => Math.abs((await centerOf(pin)).y - tilted.y), { timeout: 30000 })
		.toBeGreaterThan(15);
	await page.getByRole('button', { name: 'Map Modes' }).press('Enter');
	await page.getByRole('radio', { name: 'OpenHikes', exact: true }).press('Space');
	await page.keyboard.press('Escape');
	await expect.poll(() => centerOf(pin), { timeout: 30000 }).toEqual(before);
});

async function onLine(page: Page) {
	const shot = await page.screenshot({ scale: 'css' });
	return page.evaluate(async (data) => {
		const image = new Image();
		image.src = 'data:image/png;base64,' + data;
		await image.decode();
		const canvas = document.createElement('canvas');
		canvas.width = image.width;
		canvas.height = image.height;
		const context = canvas.getContext('2d');
		if (!context) return;
		context.drawImage(image, 0, 0);
		const pixels = context.getImageData(0, 0, image.width, image.height).data;
		for (let y = 330; y > 100; y--) {
			for (let x = 650; x < 830; x++) {
				const i = 4 * (image.width * y + x);
				if (pixels[i] === 27 && pixels[i + 1] === 127 && pixels[i + 2] === 59) return { x, y };
			}
		}
	}, shot.toString('base64'));
}

test('3D takes hold of a visible slope in Edit Route', async ({ page }) => {
	test.setTimeout(120000);
	await page.setViewportSize({ width: 1080, height: 720 });
	await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
	await serveHike(page, WALK.id, 200, WALK.text);
	await page.goto('/' + WALK.id + '/edit');
	const handle = page.getByRole('button', { name: 'End handle on the map' });
	await expect(handle).toBeVisible();
	const before = await centerOf(handle);
	await in3D(page);
	await expect.poll(() => centerOf(handle), { timeout: 45000 }).not.toEqual(before);
	await expect.poll(() => showsTerrain(page), { timeout: 45000 }).toBe(true);
	await expect.poll(() => onLine(page), { timeout: 30000 }).toBeDefined();
	const point = await onLine(page);
	if (!point) throw new Error('No line visible');
	await page.mouse.click(point.x, point.y);
	const via = page.getByRole('button', { name: 'Spot the line is pulled through' });
	await expect(via).toBeVisible({ timeout: 15000 });
	const spot = await centerOf(via);
	expect(Math.hypot(spot.x - point.x, spot.y - point.y)).toBeLessThan(12);
	await via.press('ArrowRight');
	await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled({
		timeout: 30000
	});
	await expect(via).toBeFocused();
});

test('3D keeps a draggable stop under the pointer and moves it with the keyboard', async ({
	page
}) => {
	test.setTimeout(120000);
	await page.setViewportSize({ width: 1024, height: 690 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/make#1..opsg7CojpxY4-Jn1e');
	const pin = page.getByRole('button', { name: 'Stop 1, Start' });
	await expect(pin).toBeVisible();
	const before = await centerOf(pin);
	await in3D(page);
	await expect.poll(() => centerOf(pin), { timeout: 45000 }).not.toEqual(before);
	await expect.poll(() => showsTerrain(page), { timeout: 45000 }).toBe(true);
	// Test in one turn, before MapLibre measures the real ridge again.
	const covered = await pin.evaluate((element) => {
		element.classList.add('maplibregl-marker-covered');
		element.focus();
		const state = {
			focused: document.activeElement === element,
			pointer: getComputedStyle(element).pointerEvents,
			visibility: getComputedStyle(element).visibility
		};
		element.classList.remove('maplibregl-marker-covered');
		return state;
	});
	expect(covered).toEqual({ focused: false, pointer: 'none', visibility: 'hidden' });
	await expect(pin).toBeVisible();
	const start = await centerOf(pin);
	const x = start.x > 700 ? start.x - 40 : start.x + 40;
	const y = start.y > 340 ? start.y - 30 : start.y + 30;
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(x, y, { steps: 5 });
	await page.mouse.up();
	await expect
		.poll(
			async () => {
				const to = await centerOf(pin);
				return Math.hypot(x - to.x, y - to.y);
			},
			{ timeout: 15000 }
		)
		.toBeLessThan(5);
	await pin.press('ArrowRight');
	await expect
		.poll(async () => Math.abs((await centerOf(pin)).x - x - 10), { timeout: 15000 })
		.toBeLessThan(5);
	await expect(pin).toBeFocused();
});

test('on a narrow map Enter and a click agree on the slope, which stays under the ring on zoom', async ({
	page
}) => {
	test.setTimeout(120000);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/make#1..opsg7CojpxY4-Jn1e');
	await in3D(page);
	const map = page.locator('canvas.maplibregl-canvas');
	const ring = page.locator('.maplibre-crosshair');
	await map.press('Alt+ArrowDown');
	const point = await centerOf(ring);
	const stop = page.getByRole('button', { name: /Stop 3/ });
	await map.press('Enter');
	await expect(stop).toBeVisible();
	const here = await centerOf(stop);
	expect(Math.hypot(point.x - here.x, point.y - here.y)).toBeLessThan(5);
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	await expect(stop).toHaveCount(0);
	await page.mouse.click(point.x, point.y);
	await expect(stop).toBeVisible();
	const clicked = await centerOf(stop);
	expect(Math.hypot(clicked.x - here.x, clicked.y - here.y)).toBeLessThan(5);
	await page.getByRole('button', { name: 'Zoom in' }).click();
	await expect
		.poll(
			async () => {
				const zoomed = await centerOf(stop);
				return Math.hypot(zoomed.x - clicked.x, zoomed.y - clicked.y);
			},
			{ timeout: 15000 }
		)
		.toBeLessThan(5);
});
