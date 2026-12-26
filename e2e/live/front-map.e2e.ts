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
