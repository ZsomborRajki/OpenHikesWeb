import { encodeLine } from '../src/lib/hikes/share-line.ts';
import { photo, article } from '../src/lib/places/photos/media.fixtures.ts';
import { test, expect, openHike, WALK } from './support/app.ts';
import { mapSurface } from './support/map.ts';
import { servePhotos } from './support/photos.ts';

const address = '/trails#29768@49.35,8.27';

test('a trail has a credited strip and ordered pins. A viewer returns to its opener', async ({
	page
}) => {
	await servePhotos(page);
	await page.goto(address);
	const strip = page.getByRole('region', { name: 'Photos Along the Trail' });
	await expect(strip.getByRole('img')).toHaveCount(2);
	await expect(strip.getByRole('link', { name: 'Wikimedia Commons' })).toHaveCount(2);
	const second = strip.getByRole('button', { name: /Lake 2/ });
	const slider = page.getByRole('slider', { name: 'Position along the trail' });
	await expect(slider).toBeVisible();
	await second.focus();
	const pin = page.getByRole('button', { name: /Photo 2 on the map/ });
	await expect(pin).toHaveAttribute('aria-current', 'true');
	await expect(slider).not.toHaveAttribute('aria-valuenow', '0');
	await second.press('Enter');
	const viewer = page.getByRole('dialog', { name: 'Photos' });
	await expect(viewer).toContainText('Jo 2');
	await page.keyboard.press('ArrowLeft');
	await expect(viewer.getByRole('img', { name: 'Lake 1.jpg' })).toBeVisible();
	await expect(viewer.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute(
		'href',
		photo().licenseURL
	);
	await page.keyboard.press('+');
	await expect(viewer).toContainText('150%');
	await page.keyboard.press('Shift+ArrowRight');
	await expect(viewer.getByRole('img')).toHaveAttribute('style', /-48px/);
	await page.keyboard.press('Escape');
	await expect(second).toBeFocused();
	await pin.press('Enter');
	await viewer.getByRole('button', { name: 'Show on Map' }).click();
	await expect(pin).toBeFocused();
	await expect(pin).toHaveAttribute('aria-current', 'true');
});
test('a list waits for an explicit area search', async ({ page }) => {
	let requests = 0;
	page.on('request', (r) => {
		if (r.url().includes('/api/photos')) requests++;
	});
	await servePhotos(page);
	await page.goto('/trails');
	await expect(page.getByRole('listitem').first()).toBeVisible();
	await mapSurface(page).press('ArrowRight');
	const button = page.getByRole('button', { name: 'Search This Area' });
	await expect(button).toBeEnabled();
	expect(requests).toBe(0);
	await button.press('Enter');
	await expect(page.getByRole('region', { name: 'Photos in This Area' })).toBeVisible();
	expect(requests).toBeGreaterThan(0);
});
test('data saver leaves the gallery out even on opening a trail', async ({ page }) => {
	await page.addInitScript(() =>
		Object.defineProperty(navigator, 'connection', { value: { saveData: true } })
	);
	const requests: string[] = [];
	page.on('request', (r) => {
		if (r.url().includes('/api/photos')) requests.push(r.url());
	});
	await page.goto(address);
	await expect(page.getByRole('slider')).toBeVisible();
	expect(requests).toEqual([]);
});
test('a changed image disappears and an unavailable search can be retried', async ({ page }) => {
	await servePhotos(page);
	let busy = true;
	await page.route('**/api/photos', (r) =>
		busy ? r.fulfill({ status: 503, headers: { 'retry-after': '0' } }) : r.fallback()
	);
	await page.route('**/api/photos/*/960', (r) => r.fulfill({ status: 409 }));
	await page.goto(address);
	const retry = page.getByRole('button', { name: 'Retry Photos' });
	await expect(retry).toBeVisible();
	busy = false;
	await retry.press('Enter');
	await expect(page.getByRole('heading', { name: 'Mühlenweg' })).toBeFocused();
	const first = page.getByRole('button', { name: /Lake 1.jpg 1/ });
	await first.click();
	await expect(first).toHaveCount(0);
	await expect
		.poll(() => page.evaluate(() => document.activeElement === document.body))
		.toBe(false);
	await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('a place keeps its credited extract even when its photo has to wait', async ({ page }) => {
	await servePhotos(page);
	const line = encodeLine([
		{ latitude: 47.731226, longitude: 12.80729 },
		{ latitude: 47.732, longitude: 12.808 }
	]);
	let partial = true;
	await page.route('**/api/places/Q31804531', (r) =>
		r.fulfill({
			json: partial
				? { article, photo: null, photoIncomplete: true, retryAfterSeconds: 0 }
				: { article, photo: photo() }
		})
	);
	await openHike(page, {
		...WALK,
		text: JSON.stringify({ ...(JSON.parse(WALK.text) as object), line })
	});
	await page.getByRole('button', { name: 'Places Around Trail' }).click();
	await page
		.getByRole('region', { name: 'Find Places' })
		.getByRole('button', { name: /Kienberg/ })
		.click();
	const card = page.getByRole('dialog', { name: 'Kienberg' });
	await expect(card).toContainText(article.extract);
	await expect(card.getByRole('link', { name: 'Kienberg on Wikipedia' })).toHaveAttribute(
		'href',
		article.url
	);
	await expect(card).toContainText(article.credit);
	partial = false;
	await card.getByRole('button', { name: 'Retry Wikimedia' }).press('Enter');
	await expect(card.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
	await expect(card.getByRole('img', { name: 'Lake 1.jpg' })).toBeVisible();
	await expect(card).toContainText('Jo 1');
});

test('swiping through the viewer and zooming by wheel keeps Show on Map on the new photo', async ({
	page,
	browserName,
	isMobile
}) => {
	await servePhotos(page);
	await page.goto(address);
	const strip = page.getByRole('region', { name: 'Photos Along the Trail' });
	await expect(strip.getByRole('img')).toHaveCount(2);
	const height = async () => (await page.getByRole('main').boundingBox())?.height ?? 0;
	const medium = await height();
	if (isMobile) {
		await page.getByRole('button', { name: 'Resize panel' }).click();
		await expect.poll(height).toBeGreaterThan(medium);
	}
	const first = strip.getByRole('button').first();
	await first.press('Enter');
	const viewer = page.getByRole('dialog', { name: 'Photos' });
	const image = viewer.getByRole('img', { name: 'Lake 1.jpg' });
	await expect(image).toBeVisible();
	const box = await image.boundingBox();
	if (!box) throw new Error('Missing photograph');
	const y = box.y + box.height / 2;
	await page.mouse.move(box.x + box.width * 0.75, y);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width * 0.25, y, { steps: 4 });
	await page.mouse.up();
	await expect(viewer).toContainText('Jo 2');
	// Playwright has no mobile WebKit wheel input.
	if (isMobile && browserName === 'webkit') {
		await viewer.getByRole('img', { name: 'Lake 2.jpg' }).dispatchEvent('wheel', { deltaY: -80 });
	} else await page.mouse.wheel(0, -80);
	await expect(viewer).toContainText('120%');
	await viewer.getByRole('button', { name: 'Show on Map' }).click();
	await expect(first).toBeFocused();
	if (isMobile) await expect.poll(height).toBe(medium);
	await expect(page.getByRole('button', { name: /Photo 2 on the map/ })).toHaveAttribute(
		'aria-current',
		'true'
	);
});

for (const from of ['/', '/trails']) {
	test(
		'explicit town search from ' + from + ' restores the gallery on Back but leaves a reload alone',
		async ({ page }) => {
			await servePhotos(page);
			await page.route('**/api/search', (r) =>
				r.fulfill({
					json: {
						places: [{ name: 'Haßloch', kind: 'town', id: 'n42', latitude: 49.3, longitude: 8.31 }],
						trails: []
					}
				})
			);
			await page.goto(from);
			const search = page.getByRole('combobox', { name: 'Search My Hikes, trails and places' });
			await search.fill('Hass');
			await page
				.getByRole('listbox')
				.getByRole('option', { name: /Haßloch/ })
				.click();
			await page.getByRole('button', { name: 'Search This Area' }).press('Enter');
			const strip = page.getByRole('region', { name: 'Photos in This Area' });
			await expect(strip).toBeVisible();
			await page.getByRole('listitem').first().getByRole('button').press('Enter');
			await expect(page.getByRole('heading', { name: 'On the Trail' })).toBeVisible();
			await page.goBack();
			await expect(strip).toBeVisible();
			await page.reload();
			await expect(page.getByRole('listitem').first()).toBeVisible();
			await expect(strip).toHaveCount(0);
		}
	);
}

test('a photo outside a zoomed stretch does not move the chart marker to its edge', async ({
	page
}) => {
	await servePhotos(page);
	await page.goto(address);
	const slider = page.getByRole('slider', { name: 'Position along the trail' });
	const second = page
		.getByRole('region', { name: 'Photos Along the Trail' })
		.getByRole('button', { name: /Lake 2/ });
	await second.focus();
	const distance = Number(await slider.getAttribute('aria-valuenow'));
	expect(distance).toBeGreaterThan(0);
	await slider.press('Home');
	await slider.press('Enter');
	await slider.press('ArrowRight');
	await slider.press('Enter');
	const reset = page.getByRole('button', { name: 'Reset Zoom' });
	await expect(reset).toBeVisible();
	expect(Number(await slider.getAttribute('aria-valuemax'))).toBeLessThan(distance);
	await second.focus();
	await expect(slider).toHaveAttribute('aria-valuenow', '0');
	await reset.press('Enter');
	await second.focus();
	await expect(slider).toHaveAttribute('aria-valuenow', String(distance));
});
