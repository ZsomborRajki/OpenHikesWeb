import de from '../src/lib/general/catalogs/de.json' with { type: 'json' };
import { springWithFacts } from './support/tiles.ts';
import { readFile } from 'node:fs/promises';
import { expect, openHike, test, WALK } from './support/app.ts';
test('the list and the map open one card and only added places join the download', async ({
	page
}) => {
	await openHike(page, WALK);
	await page.getByRole('button', { name: 'Places Around Trail' }).press('Enter');
	const region = page.getByRole('region', { name: 'Find Places' });
	const row = region.getByRole('button', { name: /Knogel/ });
	await expect(row).toContainText('2.7 km along');
	await row.click();
	const card = page.getByRole('dialog', { name: 'Knogel' });
	await expect(card).toContainText('682 m');
	await card.getByRole('button', { name: 'Add to GPX' }).press('Enter');
	await card.press('Escape');
	await expect(row).toBeFocused();
	const pin = page.getByRole('button', { name: /Knogel on the map/ });
	await pin.press('Enter');
	await expect(card.getByRole('button', { name: 'Remove from GPX' })).toBeVisible();
	await card.getByRole('button', { name: 'Close' }).click();
	await expect(pin).toBeFocused();
	await region.getByText('Filter by kind').click();
	await region.getByRole('checkbox', { name: 'Summit' }).uncheck();
	await expect(pin).toHaveCount(0);
	await region.getByRole('radio', { name: '50 m', exact: true }).check();
	await expect(region).toContainText('No matching places');
	await region.getByRole('button', { name: 'Search This Area' }).click();
	await expect(region).toContainText('by distance from the search center');
	const pending = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download GPX' }).click();
	const text = await readFile(await (await pending).path(), 'utf8');
	expect(text.match(/<wpt /gu)).toHaveLength(3);
	expect(text).toContain('<name>Knogel</name>');
	expect(text).toContain('<sym>Summit</sym>');
});
test('a pin can reopen a place as soon as Escape restores focus to its row', async ({ page }) => {
	await openHike(page, WALK);
	await page.getByRole('button', { name: 'Places Around Trail' }).press('Enter');
	const region = page.getByRole('region', { name: 'Find Places' });
	await region.getByRole('button', { name: /Knogel/ }).click();
	const card = page.getByRole('dialog', { name: 'Knogel' });
	await card.getByRole('button', { name: 'Add to GPX' }).press('Enter');
	// A browser can deliver the previous close event after the next activation.
	const pin = page.getByRole('button', { name: /Knogel on the map/ });
	await pin.evaluate((element) => {
		if (!(element instanceof HTMLButtonElement)) throw new Error('Expected a pin button');
		document.addEventListener(
			'cancel',
			() => {
				document.addEventListener('focusin', () => queueMicrotask(() => element.click()), {
					once: true
				});
			},
			{ capture: true, once: true }
		);
	});
	await card.press('Escape');
	await expect(card.getByRole('button', { name: 'Remove from GPX' })).toBeVisible();
	await card.getByRole('button', { name: 'Close' }).click();
	await expect(pin).toBeFocused();
});

test('removing the last added waypoint returns focus to the search', async ({ page }) => {
	await openHike(page, WALK);
	const find = page.getByRole('button', { name: 'Places Around Trail' });
	await find.press('Enter');
	const region = page.getByRole('region', { name: 'Find Places' });
	await region.getByRole('button', { name: /Knogel/ }).press('Enter');
	const card = page.getByRole('dialog', { name: 'Knogel' });
	await card.getByRole('button', { name: 'Add to GPX' }).press('Enter');
	await card.press('Escape');
	await region.getByText('Added to GPX (1)').click();
	await region.getByRole('button', { name: 'Knogel', exact: true }).press('Enter');
	await card.getByRole('button', { name: 'Remove from GPX' }).press('Enter');
	await card.getByRole('button', { name: 'Close' }).press('Enter');
	await expect(find).toBeFocused();
});
test('a waymarked day hike exports a place picked from its own corridor', async ({ page }) => {
	await page.goto('/trails');
	await page
		.getByRole('button', { name: /Mühlenweg/ })
		.first()
		.click();
	await page.getByRole('button', { name: 'Places Around Trail' }).click();
	await page
		.getByRole('region', { name: 'Find Places' })
		.getByRole('button', { name: /Tierheim Haßloch/ })
		.click();
	await page.getByRole('button', { name: 'Add to GPX' }).click();
	await page.getByRole('button', { name: 'Close', exact: true }).click();
	const pending = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download GPX' }).click();
	expect(await readFile(await (await pending).path(), 'utf8')).toContain(
		'<name>Tierheim Haßloch</name>'
	);
});

test.describe('a German place card', () => {
	test.use({ locale: 'de-DE' });
	test('translates the spring’s tags and keeps the original note', async ({ page }) => {
		await springWithFacts(page);
		await openHike(page, WALK);
		await page.getByRole('button', { name: de.placesAroundTrail }).press('Enter');
		await page.getByRole('button', { name: /Quelle auf der Karte/ }).press('Enter');
		const card = page.getByRole('dialog', { name: de.spring });
		await expect(card.getByRole('definition')).toHaveText([
			de.factNo,
			de.waterMapped,
			de.accessCustomers,
			'Only in summer'
		]);
	});
});
