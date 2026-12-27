import type { Page } from '@playwright/test';
import { expect, openHike, test } from './support/app.ts';
import { pin, stretchColors } from './support/map.ts';

const STYLES = [
	'OpenHikes',
	'OpenHikes Dark',
	'OpenHikes Terrain',
	'OpenHikes Terrain Dark',
	'OSM Carto'
];

function picker(page: Page) {
	const modes = page.getByRole('button', { name: 'Map Modes' });
	const dialog = page.getByRole('dialog', { name: 'Map Modes' });
	const choice = (name: string) => dialog.getByRole('radio', { name, exact: true });
	const auto = dialog.getByRole('switch', { name: 'Match device appearance' });
	const routes = dialog.getByRole('switch', { name: 'Hiking Routes' });
	return { modes, dialog, choice, auto, routes };
}

test('the keyboard can choose every map and follow the device or keep a different appearance', async ({
	page
}) => {
	await page.emulateMedia({ colorScheme: 'light' });
	await openHike(page);
	const { modes, dialog, choice, auto, routes } = picker(page);
	const address = page.url();
	await modes.press('Enter');
	const group = dialog.getByRole('radiogroup', { name: 'Map style' });
	await expect(group.getByRole('radio')).toHaveCount(STYLES.length);
	await expect(auto).toBeChecked();
	await expect(choice('OpenHikes')).toBeChecked();
	await expect(choice('OSM Carto')).toHaveAccessibleDescription('Loads tiles from OpenStreetMap');
	for (const name of STYLES.slice(1)) {
		await group.getByRole('radio', { checked: true }).press('ArrowDown');
		await expect(choice(name)).toBeChecked();
		await expect(choice(name)).toBeFocused();
	}
	await expect(auto).toHaveCount(0);
	await expect(routes).toBeChecked();
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect(choice('OSM Carto')).toBeChecked();
	await choice('OpenHikes Terrain').check();
	await expect(auto).not.toBeChecked();
	await auto.press('Space');
	await expect(choice('OpenHikes Terrain Dark')).toBeChecked();
	await page.emulateMedia({ colorScheme: 'light' });
	await expect(choice('OpenHikes Terrain')).toBeChecked();
	await dialog.getByRole('button', { name: 'Done' }).press('Enter');
	await expect(modes).toBeFocused();
	expect(page.url()).toBe(address);
});

test('the map and route scale switch together and navigation preserves the choice until reload', async ({
	page
}) => {
	await page.emulateMedia({ colorScheme: 'dark' });
	await openHike(page);
	const { modes, choice, routes } = picker(page);
	const start = pin(page, 'Start and finish');
	await expect(start).toBeVisible();
	const from = await start.boundingBox();
	const colors = await stretchColors(page);
	expect(colors.length).toBeGreaterThan(0);
	await modes.click();
	await expect(choice('OpenHikes Dark')).toBeChecked();
	await routes.uncheck();
	await choice('OpenHikes Terrain').check();
	await page.keyboard.press('Escape');
	await expect(modes).toBeFocused();
	expect(await stretchColors(page)).not.toEqual(colors);
	expect(await start.boundingBox()).toEqual(from);
	await page.getByRole('link', { name: 'Edit Route' }).click();
	await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();
	await modes.press('Enter');
	await expect(choice('OpenHikes Terrain')).toBeChecked();
	await expect(routes).not.toBeChecked();
	await page.reload();
	await modes.press('Enter');
	await expect(choice('OpenHikes Dark')).toBeChecked();
	await expect(routes).toBeChecked();
});

test('the terrain key follows the height units even on a short screen', async ({ page }) => {
	await page.setViewportSize({ width: 580, height: 360 });
	await openHike(page);
	const { modes, choice, dialog } = picker(page);
	await page.getByText(/^Units ·/).press('Enter');
	await page
		.getByRole('combobox', { name: 'Distance, elevation, speed and wind' })
		.selectOption('us');
	await modes.press('Enter');
	await expect(dialog).toContainText('contour heights in feet');
	await page.setViewportSize({ width: 320, height: 568 });
	await expect.poll(() => dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
	await expect(choice('OpenHikes Terrain Dark')).toBeInViewport();
	await choice('OpenHikes Terrain Dark').check();
	await dialog.getByRole('button', { name: 'Done' }).click();
	await expect(modes).toBeFocused();
});
