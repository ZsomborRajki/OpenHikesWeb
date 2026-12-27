import { expect, test } from './support/app.ts';

test.describe('the site’s other pages', () => {
	test('says on the front page what opens here, and where to get the app', async ({ page }) => {
		await page.goto('/');

		await expect(page).toHaveTitle('Trails · OpenHikes');
		await expect(
			page.getByText('My Hikes keeps only the copies you save in this browser')
		).toBeVisible();
		await expect(page.getByRole('link', { name: 'Get OpenHikes' })).toHaveAttribute(
			'href',
			'https://apps.apple.com/app/id6787467479'
		);
	});

	test('leads from the front page to a trail of one’s own, and back', async ({ page }) => {
		await page.goto('/');

		await page.getByRole('link', { name: 'Make a Trail' }).click();

		await expect(page.getByRole('heading', { name: 'New Trail', level: 1 })).toBeVisible();
		await expect(page).toHaveTitle('New Trail · OpenHikes');

		await page.getByRole('button', { name: 'Trails', exact: true }).click();

		await expect(page.getByRole('heading', { name: 'Trails', level: 1 })).toBeVisible();
	});

	test('leads from the front page to a GPX file of one’s own, and back', async ({ page }) => {
		await page.goto('/');

		await page.getByRole('link', { name: 'Import GPX' }).click();

		await expect(page.getByRole('heading', { name: 'Edit a GPX File', level: 1 })).toBeVisible();
		await expect(page).toHaveTitle('Edit a GPX File · OpenHikes');

		await page.getByRole('button', { name: 'Trails', exact: true }).click();

		await expect(page.getByRole('heading', { name: 'Trails', level: 1 })).toBeVisible();
	});

	test('says so at an address with nothing behind it, and leads to the front page', async ({
		page
	}) => {
		await page.goto('/plan');

		await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible();

		await page.getByRole('link', { name: 'Trails' }).click();

		await expect(page.getByRole('heading', { name: 'Trails' })).toBeVisible();
	});

	test('never asks for a hike at an address that is no link', async ({ page }) => {
		const asked: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/')) asked.push(request.url());
		});

		await page.goto('/thumseeWalkFixture001');

		await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible();
		expect(asked).toEqual([]);
	});
});
