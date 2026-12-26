import { expect, openHike, test } from '../support/app.ts';
import de from '#lib/general/catalogs/de.json' with { type: 'json' };
import en from '#lib/general/catalogs/en.json' with { type: 'json' };

test('switches map labels, credits and pin names in place on the same shared hike', async ({
	page
}) => {
	const failures: string[] = [];
	page.on('pageerror', (e) => failures.push(e.message));
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await openHike(page);
	const canvas = page.locator('canvas.maplibregl-canvas');
	await expect(canvas).toBeVisible();
	const start = page.getByRole('img', { name: en.startAndFinish, exact: true });
	await expect(start).toBeInViewport();
	const original = await canvas.evaluateHandle((element) => element);
	const address = page.url();
	await page.getByText('Language · English', { exact: true }).press('Enter');
	for (const [choice, current, next] of [
		['de', en, de],
		['auto', de, en]
	] as const) {
		await page.getByRole('combobox', { name: current.language, exact: true }).selectOption(choice);
		await expect(canvas).toHaveAttribute('aria-label', next.map);
		await expect(page.getByRole('link', { name: '© ' + next.osmContributors })).toHaveAttribute(
			'href',
			'https://www.openstreetmap.org/copyright'
		);
		const pin = page.getByRole('img', { name: next.startAndFinish, exact: true });
		await expect(pin).toBeInViewport();
		expect(await original.evaluate((element) => element.isConnected)).toBe(true);
		expect(page.url()).toBe(address);
	}
	expect(failures).toEqual([]);
});
