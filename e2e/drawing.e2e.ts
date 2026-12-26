import { expect, test } from './support/app.ts';
import { legLine, legPoints, mapSurface, stops } from './support/map.ts';

test('a drawing keeps its bends, survives reload and takes one Undo', async ({ page }) => {
	await page.goto('/make');
	const draw = page.getByRole('switch', { name: 'Draw', exact: true });
	await draw.focus();
	await page.keyboard.press('Space');
	await expect(draw).toBeChecked();
	await expect(mapSurface(page)).toBeVisible();
	const x = (page.viewportSize()?.width ?? 0) * 0.6;
	await page.mouse.move(x, 100);
	await page.mouse.down();
	await page.mouse.move(x + 65, 190, { steps: 10 });
	await page.mouse.move(x - 40, 210, { steps: 10 });
	await page.mouse.up();
	await expect(page).toHaveURL(/#2\./);
	await expect(stops(page)).toHaveCount(3);
	const url = page.url();
	const box = await stops(page).first().boundingBox();
	if (!box) throw new Error('Missing start pin');
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	await expect(stops(page)).toHaveCount(3);
	await expect(page).toHaveURL(url);
	const geometry = await legPoints(page, 'longDashes');
	expect(geometry).toEqual([11, 11]);
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	await expect(stops(page)).toHaveCount(0);
	await page.getByRole('button', { name: 'Redo', exact: true }).click();
	await expect(page).toHaveURL(url);
	await page.reload();
	await expect(draw).not.toBeChecked();
	await expect(stops(page)).toHaveCount(3);
	expect(await legPoints(page, 'longDashes')).toEqual(geometry);
	await expect(page).toHaveURL(url);
});

test('Escape cancels the stroke and Enter still adds a stop', async ({ page }) => {
	await page.goto('/make');
	await page.getByRole('switch', { name: 'Draw', exact: true }).click();
	await expect(mapSurface(page)).toBeVisible();
	const x = (page.viewportSize()?.width ?? 0) * 0.6;
	await page.mouse.move(x, 100);
	await page.mouse.down();
	await page.mouse.move(x + 65, 190, { steps: 10 });
	await page.keyboard.press('Escape');
	await page.mouse.up();
	await mapSurface(page).focus();
	await page.keyboard.press('Enter');
	await expect(stops(page)).toHaveCount(1);
	await expect(page).toHaveURL(/#1\./);
});

test('a late second finger zooms instead of drawing, then one finger draws', async ({
	page,
	browserName,
	isMobile
}) => {
	test.skip(
		browserName !== 'chromium' || !isMobile,
		'Chromium exposes a multi-touch input driver.'
	);
	await page.goto('/make');
	await page.getByRole('switch', { name: 'Draw', exact: true }).click();
	await expect(mapSurface(page)).toBeVisible();
	const driver = await page.context().newCDPSession(page);
	const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...positions: number[]) =>
		driver.send('Input.dispatchTouchEvent', {
			type,
			touchPoints: positions.map((x, id) => ({ x, id, y: 120 }))
		});
	const scale = page.getByRole('img', { name: /Map scale/ });
	const before = await scale.getAttribute('aria-label');
	await touch('touchStart', 150);
	await touch('touchMove', 180);
	await touch('touchStart', 180, 220);
	await touch('touchMove', 100, 300);
	await touch('touchEnd');
	await expect(stops(page)).toHaveCount(0);
	await expect.poll(() => scale.getAttribute('aria-label')).not.toBe(before);
	await touch('touchStart', 120);
	await touch('touchMove', 200);
	await touch('touchMove', 270);
	await touch('touchEnd');
	await expect(stops(page)).toHaveCount(2);
	await expect(page).toHaveURL(/#2\./);
});

test('a pen draws and the wheel still zooms', async ({ page, browserName, isMobile }) => {
	test.skip(browserName !== 'chromium' || isMobile, 'Chromium exposes pen input.');
	await page.goto('/make');
	await page.getByRole('switch', { name: 'Draw', exact: true }).click();
	await expect(mapSurface(page)).toBeVisible();
	const driver = await page.context().newCDPSession(page);
	const pen = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number) =>
		driver.send('Input.dispatchMouseEvent', {
			type,
			x,
			y: 130,
			pointerType: 'pen',
			button: 'left',
			buttons: type === 'mouseReleased' ? 0 : 1
		});
	await pen('mousePressed', 750);
	await pen('mouseMoved', 850);
	await pen('mouseReleased', 950);
	await expect(stops(page)).toHaveCount(2);
	await expect(page).toHaveURL(/#2\./);
	const scale = page.getByRole('img', { name: /Map scale/ });
	const before = await scale.getAttribute('aria-label');
	await page.mouse.move(800, 200);
	await page.mouse.wheel(0, -120);
	await expect.poll(() => scale.getAttribute('aria-label')).not.toBe(before);
	await expect(stops(page)).toHaveCount(2);
});

test('a drag over a mapped trail keeps the matched path on reload', async ({ page }) => {
	await page.goto('/make#1..opsg7CojpxY4-Jn1e');
	await expect.poll(() => legPoints(page, 'solid')).toEqual([74]);
	await page.getByRole('switch', { name: 'Draw', exact: true }).click();
	const path = await legLine(page, 'solid').evaluate((line: SVGPathElement) =>
		Array.from({ length: 31 }, (_, i) => {
			const p = line.getPointAtLength(line.getTotalLength() * (0.2 + (0.6 * i) / 30));
			return { x: p.x, y: p.y };
		})
	);
	await page.getByRole('button', { name: 'Start Over', exact: true }).click();
	await expect(stops(page)).toHaveCount(0);
	for (const [i, p] of path.entries()) {
		await page.mouse.move(p.x, p.y);
		if (!i) await page.mouse.down();
	}
	await page.mouse.up();
	await expect(page).toHaveURL(/#2\./);
	await expect(legLine(page, 'solid')).toBeVisible();
	const points = await legPoints(page, 'solid');
	expect(points.reduce((sum, n) => sum + n, 0)).toBeGreaterThan(10);
	const url = page.url();
	await page.reload();
	expect(await legPoints(page, 'solid')).toEqual(points);
	await expect(page).toHaveURL(url);
});
