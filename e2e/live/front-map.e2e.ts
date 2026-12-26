import de from '#lib/general/catalogs/de.json' with { type: 'json' };
import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { expect, test } from '../support/app.ts';

for (const size of [
	{ width: 1280, height: 800 },
	{ width: 320, height: 480 }
]) {
	test(
		'zoom keeps the addressed center when map credits appear at width ' + String(size.width),
		async ({ page }) => {
			await page.setViewportSize(size);
			await page.goto('/#map=49.300,8.310,11.50');
			for (const zoom of ['12.50', '13.50']) {
				await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
				await expect(
					page
						.locator('.maplibregl-ctrl-attrib')
						.getByRole('link', { name: '© OpenStreetMap contributors' })
				).toBeVisible();
				await expect(page.getByRole('listitem').first()).toBeVisible();
				await page.getByRole('button', { name: 'Zoom in' }).press('Enter');
				await expect
					.poll(() => new URL(page.url()).hash.split('&map=')[1])
					.toBe('49.300,8.310,' + zoom);
				await page.reload();
			}
		}
	);
}

test.describe('a German browser', () => {
	test.use({ locale: 'de-DE' });
	test('wrapped credits keep the addressed and panned centers under the keyboard crosshair', async ({
		page
	}) => {
		await page.setViewportSize({ width: 320, height: 720 });
		await page.emulateMedia({ reducedMotion: 'reduce' });
		// Guarantee another row even when the browser's fallback font is narrow.
		await page.route('**/assets/de.*.json', (r) =>
			r.fulfill({ json: { ...de, iconsCredit: Array(5).fill(de.iconsCredit).join(' · ') } })
		);
		await page.goto('/#map=49.300,8.310,11.50');
		const canvas = page.locator('canvas.maplibregl-canvas');
		const credits = page.locator('.maplibregl-ctrl-attrib');
		const bottom = () => credits.evaluate((el) => el.getBoundingClientRect().bottom);
		const ring = () =>
			page.locator('.maplibre-crosshair').evaluate((el) => parseFloat(el.style.top));
		const address = () => new URL(page.url()).hash.split('map=')[1];
		await expect(canvas).toHaveAttribute('aria-label', de.map);
		await expect(page.getByRole('listitem').first()).toBeVisible();
		await page.getByRole('button', { name: de.zoomIn, exact: true }).press('Enter');
		await expect.poll(address).toBe('49.300,8.310,12.50');
		const initial = await bottom();
		const y = await ring();
		await page.getByText(de.language + ' · Deutsch').press('Enter');
		await page.getByRole('combobox', { name: de.language, exact: true }).selectOption('en');
		await expect(canvas).toHaveAttribute('aria-label', en.map);
		const wrapped = await bottom();
		expect(wrapped).toBeLessThan(initial);
		await expect.poll(ring).toBeCloseTo(y + (wrapped - initial) / 2, 0);
		await page.getByRole('button', { name: en.zoomIn, exact: true }).press('Enter');
		await expect.poll(address).toBe('49.300,8.310,13.50');
		await canvas.press('ArrowRight');
		await expect.poll(address).toMatch(/^49\.300,(?!8\.310,)[\d.]+,13\.50$/);
		const panned = address();
		if (!panned) throw new Error('Missing panned center');
		await credits.locator('summary').press('Enter');
		await expect.poll(bottom).toBeLessThan(wrapped);
		await expect.poll(ring).toBeCloseTo(y + ((await bottom()) - initial) / 2, 0);
		await page.getByRole('button', { name: en.zoomIn, exact: true }).press('Enter');
		await expect.poll(address).toBe(panned.replace(/13\.50$/, '14.50'));
	});
});

test('closing credits mid-drag does not turn a horizontal pan into a change in latitude', async ({
	page
}) => {
	await page.setViewportSize({ width: 320, height: 720 });
	await page.goto('/#map=49.300,8.310,11.50');
	const credits = page.locator('.maplibregl-ctrl-attrib');
	await expect(credits.getByRole('link').first()).toBeVisible();
	await expect(page.getByRole('listitem').first()).toBeVisible();
	const bottom = () => credits.evaluate((el) => el.getBoundingClientRect().bottom);
	const initial = await bottom();
	await page.mouse.move(185, 245);
	await page.mouse.down();
	try {
		await page.mouse.move(140, 245, { steps: 5 });
		await expect.poll(bottom).toBeLessThan(initial);
		await page.mouse.move(90, 245, { steps: 5 });
	} finally {
		await page.mouse.up();
	}
	await expect(page).toHaveURL(/map=49\.300,(?!8\.310,)[\d.]+,11\.50$/);
	await page.getByRole('button', { name: en.zoomIn, exact: true }).press('Enter');
	await expect(page).toHaveURL(/map=49\.300,(?!8\.310,)[\d.]+,12\.50$/);
});
