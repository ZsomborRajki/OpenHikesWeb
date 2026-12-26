//
// The privacy policy, the terms and the support page, at the addresses both
// apps link, and the iOS app's page at /about/: plain pages beside the
// single-page app, which a shared hike's link still reaches.
//

import { expect, openHike, test } from './support/app.ts';

test.describe('the documents both apps link', () => {
	for (const [address, title] of [
		['/privacy/', 'Privacy Policy'],
		['/terms/', 'Terms & Conditions'],
		['/support/', 'Support']
	] as const) {
		test(`opens ${title} at ${address}, in English`, async ({ page }) => {
			await page.goto(address);

			await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
			await expect(page.locator('html')).toHaveAttribute('lang', 'en');
		});
	}

	test('says which part of the privacy policy is about which app', async ({ page }) => {
		await page.goto('/privacy/');

		await page.getByRole('link', { name: 'OpenHikes for Android and Wear OS' }).click();

		await expect(page).toHaveURL('/privacy/#android');
		await expect(
			page.getByRole('heading', { name: 'OpenHikes for Android and Wear OS', level: 2 })
		).toBeInViewport();
		await expect(
			page.getByRole('heading', { name: 'OpenHikes for iPhone, iPad and Apple Watch', level: 2 })
		).toBeAttached();
	});

	test('opens a translation at its address, and leads from it to another', async ({ page }) => {
		await page.goto('/de/privacy/');
		await expect(
			page.getByRole('heading', { name: 'Datenschutzerklärung', level: 1 })
		).toBeVisible();
		await expect(page.locator('html')).toHaveAttribute('lang', 'de');

		await page
			.getByRole('navigation', { name: 'Sprache' })
			.getByRole('link', { name: 'Magyar' })
			.click();

		await expect(page).toHaveURL('/hu/privacy/');
		await expect(
			page.getByRole('heading', { name: 'Adatvédelmi szabályzat', level: 1 })
		).toBeVisible();
	});

	test('leads from a translation’s support page to its own privacy policy', async ({ page }) => {
		await page.goto('/fr/support/');
		await expect(page.getByRole('heading', { name: 'Assistance', level: 1 })).toBeVisible();

		// The first is the answer about accounts, which leads to the section on sharing.
		await page
			.getByRole('link', { name: 'politique de confidentialité', exact: true })
			.first()
			.click();

		await expect(page).toHaveURL('/fr/privacy/#community');
		await expect(
			page.getByRole('heading', { name: 'Partager une randonnée avec la communauté' })
		).toBeInViewport();
	});

	test('opens the iOS app’s page at /about/, with its pictures, and leads to the documents', async ({
		page
	}) => {
		await page.goto('/about/');

		await expect(page.getByRole('heading', { name: 'OpenHikes', level: 1 })).toBeVisible();
		await expect(page.getByRole('main')).not.toContainText(/\bPro\b/i);
		const icon = page.locator('img.icon');
		await expect(icon).toHaveJSProperty('complete', true);
		expect(await icon.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(512);

		await page.getByRole('contentinfo').getByRole('link', { name: 'Terms & Conditions' }).click();

		await expect(page).toHaveURL('/terms/');
		await page.getByRole('link', { name: 'About OpenHikes' }).click();
		await expect(page).toHaveURL('/about/');
	});

	test('still opens a shared hike at its link, and asks for no hike on a document', async ({
		page
	}) => {
		const asked: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/')) asked.push(request.url());
		});
		await page.goto('/terms/');
		await expect(page.getByRole('heading', { name: 'Terms & Conditions', level: 1 })).toBeVisible();
		expect(asked).toEqual([]);

		await openHike(page);
	});
});
