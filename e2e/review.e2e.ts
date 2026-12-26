import AxeBuilder from '@axe-core/playwright';
import { demo, submit } from '../src/community/review/review.fixtures.ts';
import { expect, test } from './support/app.ts';

test('reviews a full roll by keyboard, declines a contribution and takes down the published hike', async ({
	page,
	context
}) => {
	const origin = 'http://localhost:4374';
	const local = await demo(origin);
	try {
		await submit(local.stage, null, 36);
		local.stage.clock.time++;
		await submit(local.stage, 'osm:r/42');
		await context.route(origin + '/**', async (route) => {
			const req = route.request();
			const data = req.postDataBuffer();
			let response = await local.handle(
				new Request(req.url(), {
					method: req.method(),
					headers: {
						...(await req.allHeaders()),
						...(data ? { 'Content-Length': String(data.length) } : {})
					},
					...(data ? { body: new Uint8Array(data) } : {})
				})
			);
			// Playwright bypasses interception for redirects. Follow only the
			// Worker’s own two local destinations inside the stand-in.
			if (response.status === 303) {
				const path = response.headers.get('Location');
				if (path !== '/' && path !== '/published') throw new Error('Unexpected redirect');
				response = await local.handle(new Request(origin + path));
			}
			await route.fulfill({
				status: response.status,
				headers: Object.fromEntries(response.headers),
				body: Buffer.from(await response.arrayBuffer())
			});
		});
		await page.goto(origin);
		await expect(page.getByRole('listitem').first()).toContainText('Ridge walk');
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.getByRole('link', { name: /Ridge walk/ }).press('Enter');
		await expect(page.getByRole('img', { name: /Route map/ })).toBeVisible();
		await expect(page.getByRole('img', { name: /Elevation by distance/ })).toBeVisible();
		await expect(page.getByText('Gate <closed> & quiet')).toBeVisible();
		await expect(page.getByText(/Spring/)).toBeVisible();
		await expect(page.getByRole('checkbox')).toHaveCount(36);
		await expect(page.locator('img')).toHaveCount(36);
		await expect
			.poll(() =>
				page
					.locator('img')
					.evaluateAll(
						(imgs) =>
							imgs.filter((img) => img instanceof HTMLImageElement && img.naturalWidth === 1600)
								.length
					)
			)
			.toBe(36);
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.getByRole('textbox', { name: 'Title' }).fill('Green ridge');
		await page.getByRole('checkbox', { name: 'Include photo 36' }).press('Space');
		await page.getByRole('button', { name: 'Publish' }).press('Enter');
		await page.getByRole('link', { name: /Photos for/ }).press('Enter');
		await expect(page.getByRole('textbox')).toHaveCount(0);
		await page.getByRole('button', { name: 'Decline' }).press('Enter');
		await expect(page.getByText(/No uploads/)).toBeVisible();
		await page.getByRole('link', { name: 'Published' }).press('Enter');
		await expect(page.getByRole('heading', { name: /Green ridge/ })).toContainText('Photos 1');
		await page.getByText('Take down', { exact: true }).press('Enter');
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.getByRole('button', { name: 'Confirm takedown' }).press('Enter');
		await expect(page.getByText(/No web publications/)).toBeVisible();
	} finally {
		local.close();
	}
});
