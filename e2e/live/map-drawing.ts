import { expect, type Page } from '@playwright/test';

export async function checkDrawing(page: Page) {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/make');
	await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
	const draw = page.getByRole('switch', { name: 'Draw', exact: true });
	await draw.click();
	const x = (page.viewportSize()?.width ?? 0) * 0.6;
	await page.mouse.move(x, 100);
	await page.mouse.down();
	await page.mouse.move(x + 65, 190, { steps: 10 });
	await page.mouse.move(x - 40, 210, { steps: 10 });
	await page.mouse.up();
	await expect(page).toHaveURL(/#2\./);
	await expect(page.getByRole('button', { name: /^Stop \d+/ })).toHaveCount(3);
	const pin = page.getByRole('button', { name: 'Stop 1, Start' });
	const box = await pin.boundingBox();
	if (!box) throw new Error('Missing start pin');
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	await expect(page.getByRole('button', { name: /^Stop \d+/ })).toHaveCount(3);
	const xOfStart = async () => Number((await pin.boundingBox())?.x);
	const before = await xOfStart();
	await page.mouse.move(x + 55, 120);
	await page.mouse.wheel(0, -400);
	await expect.poll(xOfStart).toBeLessThan(before - 5);
	await expect(page.getByRole('button', { name: /^Stop \d+/ })).toHaveCount(3);
}
