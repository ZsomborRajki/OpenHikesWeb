import { noon, snapshot } from '../src/lib/hikes/weather.fixtures.ts';
import { expect, test, openHike, serveHike, WALK } from './support/app.ts';

test('a shared route shows local hours and seven days by keyboard and retires an expired warning', async ({
	page
}) => {
	await page.clock.install({ time: noon - 600000 });
	const weather = snapshot([
		{
			headline: 'Flood warning',
			issuer: 'Local NWS office',
			expires: noon + 120000,
			ends: noon + 3600000,
			area: 'Valley',
			description: 'The river is rising.\nStay away from the bank.',
			instruction: 'Move uphill.'
		}
	]);
	const requests: unknown[] = [];
	await page.route('**/api/weather', (r) => {
		requests.push(r.request().postDataJSON());
		return r.fulfill({ json: weather });
	});
	await openHike(page);
	const region = page.getByRole('region', { name: 'Weather' });
	await expect(region).toContainText('Near the middle');
	await expect(region).toContainText('Europe/Vienna');
	await expect(region).toContainText('Sunrise 07:05 · Sunset 16:21');
	await expect(region.getByRole('link', { name: 'Open-Meteo' })).toHaveAttribute(
		'href',
		'https://open-meteo.com/'
	);
	await expect(region.getByRole('article')).toContainText('Stay away from the bank.');
	await expect(region.getByRole('article')).toContainText('Move uphill.');
	await expect(region.getByRole('article')).toContainText('Hazard ends');
	await expect(region.getByRole('article')).toContainText('Bulletin expires');
	await region.getByText('Today by the hour').press('Enter');
	await expect(region.getByRole('listitem')).toHaveCount(24);
	await region.getByText('Seven-day forecast').press('Space');
	await expect(region.getByRole('listitem')).toHaveCount(31);
	expect(await region.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
	await page.clock.fastForward(121000);
	await expect(region.getByRole('article')).toHaveCount(0);
	await expect(region).toContainText('Reload');
	expect(requests).toHaveLength(1);
	expect(JSON.stringify(requests)).toMatch(
		/^\[\{"latitude":47\.\d{1,2},"longitude":12\.\d{1,2}\}\]$/
	);
});

test('only the displayed trail asks, even as elevations arrive', async ({ page }) => {
	await page.clock.setFixedTime(noon);
	let count = 0;
	await page.route('**/api/weather', (r) => {
		count++;
		return r.fulfill({ json: snapshot('unavailable') });
	});
	await serveHike(page, WALK.id, 200, WALK.text);
	for (const path of ['/edit', '/make', '/' + WALK.id + '/edit', '/trails']) {
		await page.goto(path);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	}
	const row = page.getByRole('button', { name: /Mühlenweg/ }).first();
	await expect(row).toBeVisible();
	expect(count).toBe(0);
	await row.press('Enter');
	await expect(page.getByRole('region', { name: 'Weather' })).toContainText('couldn’t check');
	await expect(page.getByRole('button', { name: 'Download GPX' })).toBeEnabled();
	await page.getByRole('button', { name: 'Trails', exact: true }).click();
	await expect(row).toBeVisible();
	await expect(page.getByRole('region', { name: 'Weather' })).toHaveCount(0);
	expect(count).toBe(1);
});

test('an exhausted quota leaves the hike usable without a forecast', async ({ page }) => {
	await page.route('**/api/weather', (r) =>
		r.fulfill({ status: 429, json: { problem: 'tooMany' } })
	);
	const refusal = page.waitForResponse('**/api/weather');
	await openHike(page);
	await refusal;
	await expect(page.getByRole('region', { name: 'Weather' })).toHaveCount(0);
	await page.getByRole('link', { name: 'Edit Route' }).click();
	await expect(page.getByRole('heading', { name: 'Edit Route' })).toBeVisible();
});

test('a slow wall clock cannot extend a cached quiet report', async ({ page }) => {
	await page.clock.install({ time: noon - 600000 });
	await page.route('**/api/weather', (r) =>
		r.fulfill({ json: { ...snapshot([]), served: noon + 20000 } })
	);
	await openHike(page);
	const region = page.getByRole('region', { name: 'Weather' });
	await expect(region).toContainText('No alerts were reported');
	await page.clock.fastForward(281000);
	await expect(region).not.toContainText('No alerts were reported');
	await expect(region).toContainText('Reload');
});
