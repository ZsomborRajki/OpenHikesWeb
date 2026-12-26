import type { Page } from '@playwright/test';
import { expect, openHike, test, WALK } from './support/app.ts';
import { marker, pressLine, takeMarker } from './support/map.ts';

async function openEditor(page: Page): Promise<void> {
	await openHike(page, WALK);
	await page.getByRole('link', { name: 'Edit Route' }).click();
	await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();
}

function fragmentOf(page: Page): string {
	return new URL(page.url()).hash.slice(1);
}

function slider(page: Page, name: string) {
	return page.getByRole('slider', { name, exact: true });
}

test.describe('Edit Route history', () => {
	test('undoes and redoes Start Over and the cut before it, keeping the focus', async ({
		page
	}) => {
		await openEditor(page);
		const startOver = page.getByRole('button', { name: 'Start Over' });
		await expect(startOver).toHaveAttribute('aria-disabled', 'true');
		await slider(page, 'End of route').focus();
		await page.keyboard.press('PageDown');

		await expect(page).toHaveURL(/#1\./);
		const cut = fragmentOf(page);
		await startOver.click();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '5.3 kilometres');
		await expect(page).toHaveURL(new RegExp(`/${WALK.id}/edit$`));
		await expect(startOver).toBeFocused();
		await expect(startOver).toHaveAttribute('aria-disabled', 'true');
		await page.keyboard.press('Meta+z');
		await expect.poll(() => fragmentOf(page)).toBe(cut);
		await page.keyboard.press('Control+z');
		await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
		await page.keyboard.press('Meta+Shift+z');
		await expect.poll(() => fragmentOf(page)).toBe(cut);
		await page.keyboard.press('Control+Shift+z');
		await expect(page).toHaveURL(new RegExp(`/${WALK.id}/edit$`));
		await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
	});

	test('discards the pending handle drop when undo replaces its line', async ({ page }) => {
		await openEditor(page);
		const end = slider(page, 'End of route');
		await end.press('PageDown');
		await expect(page).toHaveURL(/#1\./);
		const cut = fragmentOf(page);
		const handle = marker(page, 'End handle on the map');
		const before = await handle.boundingBox();
		const drop = await takeMarker(page, 'End handle on the map', { x: 20, y: 25 });
		await expect.poll(() => handle.boundingBox()).not.toEqual(before);
		await page.keyboard.press('Control+z');
		await expect(page).toHaveURL(new RegExp(`/${WALK.id}/edit$`));
		await drop();
		await page.getByRole('button', { name: 'Redo' }).click();
		await expect.poll(() => fragmentOf(page)).toBe(cut);
	});

	test('releases a pull and a stretch with Escape without recording a change', async ({ page }) => {
		await openEditor(page);
		await pressLine(page, 0.3);
		const spot = marker(page, 'Spot the line is pulled through');
		await spot.press('Escape');
		await expect(spot).toHaveCount(0);
		await page.getByRole('button', { name: 'Change a Stretch' }).click();
		await slider(page, 'Start of stretch').press('ArrowRight');
		await page.keyboard.press('Escape');
		await expect(slider(page, 'Start of route')).toBeFocused();
		await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
	});

	test('keeps Undo and Redo on the current page and closes the editor on Back', async ({
		page
	}) => {
		await openEditor(page);
		await slider(page, 'Start of route').press('PageUp');
		await expect(page).toHaveURL(/#1\./);
		const cut = fragmentOf(page);
		await page.getByRole('button', { name: 'Download GPX' }).click();
		const name = page.getByRole('textbox', { name: 'Name' });
		await name.fill('Track');
		await name.press('Control+z');
		await name.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		expect(fragmentOf(page)).toBe(cut);
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect(page).toHaveURL(new RegExp(`/${WALK.id}/edit$`));
		await page.getByRole('button', { name: 'Redo' }).click();
		await expect.poll(() => fragmentOf(page)).toBe(cut);
		await page.goBack();
		await expect(page.getByRole('heading', { name: 'Thumsee Loop', level: 1 })).toBeVisible();
		await page.goForward();
		await expect(slider(page, 'Start of route')).toBeVisible();
		expect(fragmentOf(page)).toBe(cut);
	});
});
