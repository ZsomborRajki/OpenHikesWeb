import { noon, snapshot } from '../src/lib/hikes/weather.fixtures.ts';
import { expect, openHike, test } from './support/app.ts';

for (const locale of ['en-US', 'en-GB']) {
	test.describe(locale, () => {
		test.use({ locale });
		test('the walk, profile, weather and map use regional units', async ({ page }) => {
			await page.clock.setFixedTime(noon);
			let requests = 0;
			await page.route('**/api/weather', (r) => {
				requests++;
				return r.fulfill({ json: snapshot() });
			});
			await openHike(page);
			const us = locale === 'en-US';
			const weather = page.getByRole('region', { name: 'Weather' });
			await expect(weather).toContainText(us ? 'Low 34°F · High 46°F' : 'Low 1°C · High 8°C');
			await expect(weather).toContainText('Peak wind 11 mph');
			const figures = page.getByRole('definition');
			await expect(figures.first()).toHaveText('3.3 mi');
			await expect(figures.nth(1)).toHaveText('663 ft');
			await expect(figures.nth(3)).toHaveText('2,365 ft');
			await expect(figures.last()).toHaveText('2.0 mph');
			const segments = page.getByRole('region', { name: 'Segments' });
			await expect(segments).toContainText('Average Speed 1.7 mph');
			const chart = page.getByRole('slider', { name: 'Position along the hike' });
			await expect(chart).toContainText('2,000 ft');
			await expect(chart).toContainText(/\d mi/);
			await chart.press('End');
			await expect(chart).toHaveAttribute(
				'aria-valuetext',
				/^3\.3 miles · 1,732 feet · .* elapsed · -?\d+% grade · /
			);
			await page.getByRole('button', { name: 'Places Around Trail' }).press('Enter');
			await expect(
				page.getByRole('radio', { name: us ? '150 ft' : '50 yd', exact: true })
			).toBeVisible();
			const scale = page.getByRole('img', { name: /^Map scale,/ });
			await expect(scale).toHaveText(us ? /(mi|ft)\s*$/ : /(mi|yd)\s*$/);
			const url = page.url();
			await page.getByText(/^Units ·/).press('Enter');
			const roads = page.getByRole('combobox', { name: 'Distance, elevation, speed and wind' });
			const temperature = page.getByRole('combobox', { name: 'Temperature' });
			await roads.selectOption('metric');
			await temperature.selectOption(us ? 'celsius' : 'fahrenheit');
			await expect(weather).toContainText(us ? 'Low 1°C' : 'Low 34°F');
			await expect(weather).toContainText('Peak wind 17 km/h');
			await expect(figures.first()).toHaveText('5.3 km');
			await expect(figures.last()).toHaveText('3.2 km/h');
			await expect(segments).toContainText('Average Speed 2.7 km/h');
			await expect(scale).toHaveText(/m\s*$/);
			await expect(page.getByRole('radio', { name: '50 m', exact: true })).toBeVisible();
			await roads.selectOption('auto');
			await temperature.selectOption('auto');
			await expect(figures.first()).toHaveText('3.3 mi');
			await expect(weather).toContainText(us ? 'Low 34°F' : 'Low 1°C');
			expect(page.url()).toBe(url);
			expect(requests).toBe(1);
		});
	});
}

test('choices follow navigation but reload takes the browser defaults', async ({ page }) => {
	await openHike(page);
	await page.getByText(/^Units ·/).press('Enter');
	await page
		.getByRole('combobox', { name: 'Distance, elevation, speed and wind' })
		.selectOption('us');
	await page.getByRole('combobox', { name: 'Temperature' }).selectOption('fahrenheit');
	await page.getByRole('link', { name: 'Edit Route' }).click();
	const end = page.getByRole('slider', { name: 'End of route' });
	await expect(end).toHaveAttribute('aria-valuetext', '3.3 miles');
	await expect(page.getByText(/^Units ·/)).toContainText('°F');
	await page.reload();
	await expect(end).toHaveAttribute('aria-valuetext', '5.3 kilometres');
	await expect(page.getByText(/^Units ·/)).toContainText('°C');
});

test('filter inputs use miles while trail links keep kilometers', async ({ page }) => {
	await page.goto('/trails');
	await page.getByText(/^Units ·/).click();
	const roads = page.getByRole('combobox', { name: 'Distance, elevation, speed and wind' });
	await roads.selectOption('uk');
	const filters = page.getByText(/^Filter and Sort/);
	await filters.click();
	await page.getByLabel('Minimum (mi)').fill('3.5');
	await page.getByRole('button', { name: 'Apply' }).click();
	await expect(page).toHaveURL(/&min=5.633$/);
	await expect(filters).toContainText('3.5 mi');
	await roads.selectOption('auto');
	await expect(filters).toContainText('5.633 km');
	await expect(page).toHaveURL(/&min=5.633$/);
});

test('switching units preserves typed bounds and validation errors until Apply', async ({
	page
}) => {
	await page.goto('/trails');
	await page.getByText(/^Units ·/).click();
	const roads = page.getByRole('combobox', { name: 'Distance, elevation, speed and wind' });
	await page.getByText(/^Filter and Sort/).click();
	await page.getByLabel('Minimum (km)').fill('1.001');
	await page.getByLabel('Maximum (km)').fill('bad');
	await roads.selectOption('us');
	await expect(page.getByLabel('Minimum (mi)')).toHaveValue('0.622');
	await expect(page.getByLabel('Maximum (mi)')).toHaveValue('bad');
	const apply = page.getByRole('button', { name: 'Apply' });
	await apply.click();
	await expect(page.getByRole('alert')).toContainText('621,371.191 mi');
	await page.getByLabel('Maximum (mi)').fill('621371.191');
	await roads.selectOption('auto');
	await expect(page.getByLabel('Minimum (km)')).toHaveValue('1.001');
	await expect(page.getByLabel('Maximum (km)')).toHaveValue('999999.998');
	await apply.click();
	await expect(page).toHaveURL(/&min=1.001&max=999999.998$/);
});
