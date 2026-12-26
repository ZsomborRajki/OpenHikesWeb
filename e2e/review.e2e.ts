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
		const publicOrigin = 'http://localhost:4375';
		const visitor = await context.newPage();
		await context.route(publicOrigin + '/**', async (route) => {
			const req = route.request();
			const data = req.postDataBuffer();
			const response = await local.published.handle(
				new Request(req.url(), {
					method: req.method(),
					headers: await req.allHeaders(),
					...(data ? { body: new Uint8Array(data) } : {})
				})
			);
			await route.fulfill({
				status: response.status,
				headers: Object.fromEntries(response.headers),
				body: Buffer.from(await response.arrayBuffer())
			});
		});
		await submit(local.stage, null, 36);
		await visitor.goto(publicOrigin);
		await expect(visitor.getByRole('status')).toHaveText('No hikes');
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
		for (const box of await page.getByRole('checkbox').all()) await box.press('Space');
		await page.getByRole('button', { name: 'Publish' }).press('Enter');
		await expect(page.getByRole('link', { name: /Photos for/ })).toBeVisible();
		local.stage.clock.time += 59;
		await visitor.reload();
		await expect(visitor.getByRole('heading', { name: 'Green ridge' })).toBeVisible();
		await expect
			.poll(() =>
				visitor
					.locator('img')
					.evaluate((node) => node instanceof HTMLImageElement && node.naturalWidth)
			)
			.toBe(320);
		expect(local.published.cache.size).toBe(2);
		const photo = await visitor.locator('img').getAttribute('src');
		await page.getByRole('link', { name: /Photos for/ }).press('Enter');
		await expect(page.getByRole('img', { name: /Photo map/ })).toBeVisible();
		await expect(page.getByRole('textbox')).toHaveCount(0);
		await page.getByRole('button', { name: 'Decline' }).press('Enter');
		await expect(page.getByText(/No uploads/)).toBeVisible();
		await page.getByRole('link', { name: 'Published' }).press('Enter');
		await expect(page.getByRole('heading', { name: /Green ridge/ })).toContainText('Photos 36');
		await page.getByText('Take down', { exact: true }).press('Enter');
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.getByRole('button', { name: 'Confirm takedown' }).press('Enter');
		await expect(page.getByText(/No web publications/)).toBeVisible();
		expect(local.published.cache.size).toBe(0);
		local.stage.clock.time += 59;
		await visitor.reload();
		await expect(visitor.getByRole('status')).toHaveText('No hikes');
		await expect(visitor.getByRole('img')).toHaveCount(0);
		expect(await visitor.evaluate(async (path) => (await fetch(String(path))).status, photo)).toBe(
			404
		);
	} finally {
		local.close();
	}
});

test('blocks publication when one photo fails and reauthorizes before restoring review history', async ({
	page,
	context
}) => {
	const origin = 'http://localhost:4374';
	const local = await demo(origin);
	try {
		const s = await submit(local.stage);
		await context.route(origin + '/**', async (route) => {
			const url = route.request().url();
			const response =
				url.includes('/photo/') && url.includes('/1/')
					? new Response(null, { status: 503 })
					: await local.handle(new Request(url));
			await route.fulfill({
				status: response.status,
				headers: Object.fromEntries(response.headers),
				body: Buffer.from(await response.arrayBuffer())
			});
		});
		await page.goto(origin + s.path);
		await expect(page.getByRole('alert')).toContainText('couldn’t load');
		await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
		local.env.access.reviewers = new Set();
		const denied = page.waitForResponse((r) => r.url() === origin + s.path && r.status() === 403);
		await page.evaluate(() => {
			window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
			window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
		});
		await denied;
		await expect(page.getByRole('heading', { name: 'Review hike' })).toHaveCount(0);
	} finally {
		local.close();
	}
});
