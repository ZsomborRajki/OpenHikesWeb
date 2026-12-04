import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { expect, openHike, serveHike, test, TRAIL, WALK } from './support/app.ts';
import {
	dragMarker,
	dragMarkerOnto,
	hikeLine,
	legPoints,
	marker,
	pickedLine,
	pressLine,
	removedLine,
	takeMarker
} from './support/map.ts';
import { failTrailSquares, holdTrailSquares } from './support/tiles.ts';

/** Opens the golden walk's editor at `fragment`, as a link to it would, and waits for it. */
async function openEditor(page: Page, fragment = ''): Promise<void> {
	await serveHike(page, WALK.id, 200, WALK.text);
	await page.goto(`/${WALK.id}/edit${fragment === '' ? '' : `#${fragment}`}`);
	await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();
}

/** The fragment of the page's address, without its "#". */
function fragmentOf(page: Page): string {
	return new URL(page.url()).hash.slice(1);
}

function slider(page: Page, name: string): Locator {
	return page.getByRole('slider', { name, exact: true });
}

/** The figure captioned `caption` in `figures`. */
function figureIn(figures: Locator, caption: string): Locator {
	return figures
		.locator('div')
		.filter({ has: figures.page().getByRole('term').getByText(caption, { exact: true }) })
		.getByRole('definition');
}

/** The figure captioned `caption` in the strip under the chart: what the cuts leave. */
function strip(page: Page, caption: string): Locator {
	return figureIn(page.getByRole('main').locator('dl').first(), caption);
}

/** The figure of the edited line captioned `caption`. */
function figure(page: Page, caption: string): Locator {
	return figureIn(page.getByRole('region', { name: 'Figures' }), caption);
}

/** Picks the stretch out from `from` to `to` presses of Page Up past the line's start: a tenth of it each. */
async function pickStretch(page: Page, from: number, to: number): Promise<void> {
	await page.getByRole('button', { name: 'Change a Stretch' }).click();
	const [start, end] = [slider(page, 'Start of stretch'), slider(page, 'End of stretch')];
	await start.press('Home');
	await end.press('Home');
	for (let press = 0; press < to; press++) await end.press('PageUp');
	for (let press = 0; press < from; press++) await start.press('PageUp');
}

/** Moves the chart's handle named `name` `by` pixels across, with the pointer, and lets it go. */
async function dragHandle(page: Page, name: string, by: number): Promise<void> {
	await (
		await takeHandle(page, name, by)
	)();
}

/** Takes the chart's handle named `name` and moves it `by` pixels across, holding it until the function it gives is called. */
async function takeHandle(page: Page, name: string, by: number): Promise<() => Promise<void>> {
	const box = await slider(page, name).boundingBox();
	if (box === null) throw new Error(`The handle ${name} is not on the chart.`);
	const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + by / 2, y, { steps: 4 });
	await page.mouse.move(x + by, y, { steps: 4 });
	return () => page.mouse.up();
}

async function chooseFromWholeRoute(page: Page, item: string): Promise<void> {
	await page.getByRole('button', { name: 'Whole Route' }).click();
	await page.getByRole('menuitem', { name: item }).click();
}

test.describe('Edit Route on a shared hike', () => {
	test('opens from the hike’s screen with the hike’s own figures, and leads back to it', async ({
		page
	}) => {
		const asked: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/hikes/')) asked.push(request.url());
		});
		await openHike(page, WALK);

		await page.getByRole('link', { name: 'Edit Route' }).click();

		await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();
		await expect(page).toHaveTitle('Edit Route · OpenHikes');
		await expect(figure(page, 'Distance')).toHaveText('5.3 km');
		await expect(strip(page, 'Removed')).toHaveText('0 m');
		await expect(marker(page, 'Start handle on the map')).toBeVisible();
		await expect(marker(page, 'End handle on the map')).toBeVisible();
		expect(asked).toHaveLength(1);

		await page.getByRole('link', { name: 'Thumsee Loop' }).click();

		await expect(page.getByRole('heading', { name: 'Thumsee Loop', level: 1 })).toBeVisible();
		expect(asked).toHaveLength(1);
	});

	test('opens the hike a link to another hike’s editor names', async ({ page }) => {
		await serveHike(page, TRAIL.id, 200, TRAIL.text);
		await openEditor(page);
		await slider(page, 'End of route').press('PageDown');
		await expect(page).toHaveURL(/#1\./);

		// A link followed in the page, which SvelteKit answers by changing the page's parameter only.
		await page.evaluate((href) => {
			Object.assign(window, { sameDocument: true });
			const link = Object.assign(document.createElement('a'), { href });
			document.body.append(link);
			link.click();
		}, `/${TRAIL.id}/edit`);

		await expect(page.getByRole('link', { name: TRAIL.title })).toBeVisible();
		expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
		await slider(page, 'End of route').press('PageDown');
		await expect(page).toHaveURL(new RegExp(`/${TRAIL.id}/edit#1\\.`));
		await page.goBack();
		await expect(page.getByRole('link', { name: WALK.title })).toBeVisible();
		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '4.7 km');
	});

	test('cuts the ends off by the keys, and says what is left', async ({ page }) => {
		await openEditor(page);
		const end = slider(page, 'End of route');

		await end.focus();
		await page.keyboard.press('PageDown');
		await page.keyboard.press('PageDown');

		await expect(end).toHaveAttribute('aria-valuetext', '4.2 km');
		await expect(strip(page, 'Distance')).toHaveText('4.2 km');
		await expect(strip(page, 'Removed')).toHaveText('1.1 km');
		await expect(figure(page, 'Distance')).toHaveText('4.2 km');
		await expect(removedLine(page)).toHaveCount(1);
		await expect(end).toBeFocused();

		const start = slider(page, 'Start of route');
		await start.focus();
		await page.keyboard.press('ArrowRight');
		await expect(start).toHaveAttribute('aria-valuetext', '105 m');
		await page.keyboard.press('Home');
		await expect(start).toHaveAttribute('aria-valuetext', '0 m');
		await expect(page).toHaveURL(/#1\./);
	});

	test('cuts an end off where a chart handle is let go', async ({ page }) => {
		await openEditor(page);
		const end = slider(page, 'End of route');

		await dragHandle(page, 'End of route', -80);

		await expect(end).not.toHaveAttribute('aria-valuetext', '5.3 km');
		await expect(strip(page, 'Removed')).not.toHaveText('0 m');
		await expect(removedLine(page)).toHaveCount(1);
		await expect(page).toHaveURL(/#1\./);
	});

	test('cuts an end off where its handle on the map is let go, or moved by the keys', async ({
		page
	}) => {
		await openEditor(page);
		const end = slider(page, 'End of route');

		await dragMarker(page, 'End handle on the map', { x: -30, y: 40 });

		await expect(end).not.toHaveAttribute('aria-valuetext', '5.3 km');
		await expect(removedLine(page)).toHaveCount(1);
		const cut = await end.getAttribute('aria-valuenow');

		const handle = marker(page, 'End handle on the map');
		await handle.focus();
		await page.keyboard.press('Shift+ArrowDown');

		await expect(end).not.toHaveAttribute('aria-valuenow', cut ?? '');
		await expect(handle).toBeFocused();
	});

	test('cuts an end off anywhere along the line its handle on the map is let go', async ({
		page
	}) => {
		await openEditor(page);
		const end = slider(page, 'End of route');

		// On a loop the end's handle lies over the start's.
		await dragMarkerOnto(page, 'End handle on the map', 0.4);

		// Some 3 km back along the 5.3 km walk, well past the kilometer the app's own drag looks within.
		await expect
			.poll(async () => Number(await end.getAttribute('aria-valuenow')))
			.toBeLessThan(2800);
		await expect(removedLine(page)).toHaveCount(1);
	});

	test('straightens a stretch picked out, and takes the step back with Undo', async ({ page }) => {
		await openEditor(page);
		const before = await legPoints(page, 'solid');

		await page.getByRole('button', { name: 'Change a Stretch' }).click();

		await expect(slider(page, 'Start of stretch')).toBeFocused();
		await expect(pickedLine(page)).toHaveCount(1);
		await expect(strip(page, 'Stretch')).toHaveText('1.8 km');
		await page.getByRole('button', { name: 'Straighten' }).click();

		await expect(page.getByRole('button', { name: 'Change a Stretch' })).toBeFocused();
		await expect(pickedLine(page)).toHaveCount(0);
		await expect.poll(() => legPoints(page, 'solid')).not.toEqual(before);
		const straightened = fragmentOf(page);
		expect(straightened).toMatch(/^1\./);

		await page.getByRole('button', { name: 'Undo' }).click();

		await expect.poll(() => legPoints(page, 'solid')).toEqual(before);
		await expect(page.getByRole('button', { name: 'Change a Stretch' })).toBeFocused();
		await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
	});

	test('takes a stretch picked out away, leaving a gap in the line', async ({ page }) => {
		await openEditor(page);
		const pieces = (await legPoints(page, 'solid')).length;
		// From half a kilometer to a kilometer along, well before the walk's pause.
		await pickStretch(page, 1, 2);

		await page.getByRole('button', { name: 'Remove' }).click();

		await expect.poll(async () => (await legPoints(page, 'solid')).length).toBe(pieces + 1);
		await expect(figure(page, 'Distance')).not.toHaveText('5.3 km');
	});

	test('leaves a stretch alone with Done, and gives the handles back to the cuts', async ({
		page
	}) => {
		await openEditor(page);
		await slider(page, 'End of route').focus();
		await page.keyboard.press('PageDown');
		const cut = fragmentOf(page);

		await page.getByRole('button', { name: 'Change a Stretch' }).click();
		await page.getByRole('button', { name: 'Done' }).click();

		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '4.7 km');
		await expect(page.getByRole('button', { name: 'Change a Stretch' })).toBeFocused();
		expect(fragmentOf(page)).toBe(cut);
	});

	test('draws a stretch along the trails, saying so while it looks', async ({ page }) => {
		await openEditor(page);
		// From the start to the trail maker's second golden stop, on the golden squares.
		await pickStretch(page, 0, 3);
		const before = await legPoints(page, 'solid');
		const release = await holdTrailSquares(page);

		await page.getByRole('button', { name: 'Follow Trails' }).click();

		await expect(page.getByRole('status').filter({ hasText: 'Finding a path…' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Straighten' })).toHaveAttribute(
			'aria-disabled',
			'true'
		);
		release();

		await expect(page.getByRole('button', { name: 'Change a Stretch' })).toBeFocused();
		await expect.poll(() => legPoints(page, 'solid')).not.toEqual(before);
		await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
	});

	test('gives up a way still being found once a handle is taken in hand, on the chart or the map', async ({
		page
	}) => {
		await openEditor(page);
		await pickStretch(page, 0, 3);
		const finding = page.getByRole('status').filter({ hasText: 'Finding a path…' });
		const end = slider(page, 'End of stretch');
		const release = await holdTrailSquares(page);

		await page.getByRole('button', { name: 'Follow Trails' }).click();
		await expect(finding).toBeVisible();
		const picked = await end.getAttribute('aria-valuenow');
		const letGoOfChart = await takeHandle(page, 'End of stretch', -40);
		// Given up while the pointer still has the handle, before any cut is made.
		await expect(finding).toHaveCount(0);
		await letGoOfChart();
		await expect(end).not.toHaveAttribute('aria-valuenow', picked ?? '');

		await page.getByRole('button', { name: 'Follow Trails' }).click();
		await expect(finding).toBeVisible();
		const letGoOfMap = await takeMarker(page, 'End handle on the map', { x: 20, y: 20 });
		await expect(finding).toHaveCount(0);
		await letGoOfMap();
		release();
		await expect(end).toBeVisible();
		await expect(pickedLine(page)).toHaveCount(1);
	});

	test('says so when no mapped trail joins the ends of the stretch', async ({ page }) => {
		await openEditor(page);
		await page.getByRole('button', { name: 'Change a Stretch' }).click();

		await page.getByRole('button', { name: 'Follow Trails' }).click();

		const alert = page.getByRole('dialog', { name: 'No trail was found between these points.' });
		await expect(alert).toContainText('Move the handles onto mapped trails');
		await alert.getByRole('button', { name: 'OK' }).click();
		await expect(page.getByRole('button', { name: 'Follow Trails' })).toBeFocused();
	});

	test('says so when the trails cannot be reached, and keeps the stretch to try again', async ({
		page
	}) => {
		await failTrailSquares(page);
		await openEditor(page);
		await page.getByRole('button', { name: 'Change a Stretch' }).click();
		const follow = page.getByRole('button', { name: 'Follow Trails' });

		await follow.click();

		const alert = page.getByRole('dialog', { name: 'OpenStreetMap trails couldn’t be reached.' });
		await expect(alert).toBeVisible();
		await expect(alert).toContainText('Try again in a moment');
		await alert.getByRole('button', { name: 'OK' }).click();

		await expect(alert).toBeHidden();
		await expect(follow).toBeFocused();
		await expect(pickedLine(page)).toHaveCount(1);
	});

	test('turns the route round, and begins the loop where the start handle stands', async ({
		page
	}) => {
		await openEditor(page);
		await page.getByRole('button', { name: 'Whole Route' }).click();
		const startHere = page.getByRole('menuitem', { name: 'Start Loop Here' });
		await expect(startHere).toHaveAttribute('aria-disabled', 'true');
		await expect(startHere).toHaveAccessibleName('Start Loop Here');
		await expect(startHere).toHaveAccessibleDescription(
			'Drag the start handle to the new start first.'
		);
		await page.keyboard.press('Escape');
		await expect(page.getByRole('button', { name: 'Whole Route' })).toBeFocused();

		await chooseFromWholeRoute(page, 'Reverse');

		await expect(page.getByRole('button', { name: 'Whole Route' })).toBeFocused();
		await expect(page).toHaveURL(/#1\./);
		const start = slider(page, 'Start of route');
		await start.focus();
		await page.keyboard.press('PageUp');
		await chooseFromWholeRoute(page, 'Start Loop Here');

		await expect(start).toHaveAttribute('aria-valuetext', '0 m');
		await expect(strip(page, 'Distance')).toHaveText('5.3 km');
		await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
	});

	test('moves through the Whole Route menu by the keys, and closes it with Escape', async ({
		page
	}) => {
		await openEditor(page);
		const button = page.getByRole('button', { name: 'Whole Route' });
		await button.focus();

		await page.keyboard.press('ArrowDown');
		await expect(page.getByRole('menuitem', { name: 'Reverse' })).toBeFocused();
		await expect(button).toHaveAttribute('aria-expanded', 'true');
		await page.keyboard.press('ArrowUp');
		await expect(page.getByRole('menuitem', { name: 'Start Loop Here' })).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('menuitem', { name: 'Start Loop Here' })).toBeFocused();
		await page.keyboard.press('Home');
		await expect(page.getByRole('menuitem', { name: 'Reverse' })).toBeFocused();
		await page.keyboard.press('Escape');

		await expect(button).toBeFocused();
		await expect(button).toHaveAttribute('aria-expanded', 'false');
		await expect(page.getByRole('menu')).toHaveCount(0);
		expect(fragmentOf(page)).toBe('');
	});

	test('closes the Whole Route menu with a second press of its button', async ({ page }) => {
		await openEditor(page);
		const button = page.getByRole('button', { name: 'Whole Route' });

		await button.click();
		await expect(page.getByRole('menuitem', { name: 'Reverse' })).toBeFocused();
		await button.click();

		await expect(button).toHaveAttribute('aria-expanded', 'false');
		await expect(page.getByRole('menu')).toHaveCount(0);
		await expect(button).toBeFocused();
	});

	test('doubles a line back, or closes it along the trails, once its ends are apart', async ({
		page
	}) => {
		await openEditor(page);
		const end = slider(page, 'End of route');
		await end.focus();
		for (let press = 0; press < 4; press++) await page.keyboard.press('PageDown');
		// A step made on the cut line, which is no loop any more.
		await chooseFromWholeRoute(page, 'Reverse');

		await chooseFromWholeRoute(page, 'Out and Back');

		await expect(end).toHaveAttribute('aria-valuetext', '6.3 km');
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect(end).toHaveAttribute('aria-valuetext', '3.2 km');

		await chooseFromWholeRoute(page, 'Close Loop');

		await expect(end).not.toHaveAttribute('aria-valuetext', '3.2 km');
		await page.getByRole('button', { name: 'Whole Route' }).click();
		await expect(page.getByRole('menuitem', { name: 'Start Loop Here' })).toBeVisible();
	});

	test('holds Start Over while a way is being found', async ({ page }) => {
		await openEditor(page);
		const end = slider(page, 'End of route');
		await end.focus();
		for (let press = 0; press < 4; press++) await page.keyboard.press('PageDown');
		// A step made on the cut line, which is no loop any more, so it can be closed.
		await chooseFromWholeRoute(page, 'Reverse');
		const startOver = page.getByRole('button', { name: 'Start Over' });
		await expect(startOver).not.toHaveAttribute('aria-disabled', 'true');
		const release = await holdTrailSquares(page);

		await chooseFromWholeRoute(page, 'Close Loop');

		await expect(page.getByRole('status').filter({ hasText: 'Finding a path…' })).toBeVisible();
		await expect(startOver).toHaveAttribute('aria-disabled', 'true');
		await startOver.press('Enter');
		await expect(page.getByRole('dialog', { name: 'Start Over?' })).toHaveCount(0);
		release();
		await expect(page.getByRole('status').filter({ hasText: 'Finding a path…' })).toHaveCount(0);
		await expect(startOver).not.toHaveAttribute('aria-disabled', 'true');
	});

	test('starts over only once asked twice, and keeps the keyboard where it was', async ({
		page
	}) => {
		await openEditor(page);
		const startOver = page.getByRole('button', { name: 'Start Over' });
		await expect(startOver).toHaveAttribute('aria-disabled', 'true');
		await slider(page, 'End of route').focus();
		await page.keyboard.press('PageDown');

		await startOver.click();
		const dialog = page.getByRole('dialog', { name: 'Start Over?' });
		await expect(dialog).toContainText('The shared hike itself is never changed.');
		await dialog.getByRole('button', { name: 'Keep Editing' }).click();
		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '4.7 km');

		await startOver.click();
		await dialog.getByRole('button', { name: 'Start Over' }).click();

		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '5.3 km');
		await expect(page).toHaveURL(new RegExp(`/${WALK.id}/edit$`));
		await expect(startOver).toBeFocused();
		await expect(startOver).toHaveAttribute('aria-disabled', 'true');
	});

	test('downloads the edited line as a GPX file, named as asked or for the hike', async ({
		page
	}) => {
		await openEditor(page);
		await slider(page, 'Start of route').focus();
		await page.keyboard.press('PageUp');
		await page.keyboard.press('PageUp');

		await page.getByRole('button', { name: 'Download GPX' }).click();
		const dialog = page.getByRole('dialog', { name: 'Name Your Route' });
		await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveAttribute(
			'placeholder',
			'Thumsee Loop'
		);
		const downloading = page.waitForEvent('download');
		await dialog.getByRole('button', { name: 'Download' }).click();
		const download = await downloading;

		expect(download.suggestedFilename()).toBe('Thumsee Loop.gpx');
		const contents = await readFile(await download.path(), 'utf8');
		const points = contents.match(/<trkpt /g)?.length ?? 0;
		expect(points).toBeGreaterThan(30);
		expect(points).toBeLessThan(49);
		// Begun where the start was cut, a kilometer along, not where the walk began.
		expect(/<trkpt lat="([\d.]+)" lon="([\d.]+)"/.exec(contents)?.slice(1)).not.toEqual([
			'47.7165000',
			'12.8661000'
		]);
		expect(contents.match(/<wpt /g)).toHaveLength(2);
		expect(contents).not.toContain('<time>');
	});

	test('keeps the edit in the address, and makes it again on a reload', async ({ page }) => {
		await openEditor(page);
		await slider(page, 'End of route').focus();
		await page.keyboard.press('PageDown');
		await page.getByRole('button', { name: 'Change a Stretch' }).click();
		await page.getByRole('button', { name: 'Straighten' }).click();
		await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
		const fragment = fragmentOf(page);
		const line = await legPoints(page, 'solid');

		await page.reload();

		await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
		expect(fragmentOf(page)).toBe(fragment);
		await expect.poll(() => legPoints(page, 'solid')).toEqual(line);
	});

	test('makes the edit in the address again on the way back to it', async ({ page }) => {
		await openEditor(page);
		await slider(page, 'End of route').focus();
		await page.keyboard.press('PageDown');
		await expect(page).toHaveURL(/#1\./);
		const fragment = fragmentOf(page);

		await page.getByRole('link', { name: 'Thumsee Loop' }).click();
		await expect(page.getByRole('heading', { name: 'Thumsee Loop', level: 1 })).toBeVisible();
		await page.goBack();

		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '4.7 km');
		expect(fragmentOf(page)).toBe(fragment);
		await page.goForward();
		await expect(page.getByRole('heading', { name: 'Thumsee Loop', level: 1 })).toBeVisible();
		await page.goBack();
		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '4.7 km');
	});

	test('opens another edit of the hike opened in the same tab, and the one before it on Back', async ({
		page
	}) => {
		await openEditor(page);
		await slider(page, 'End of route').press('PageDown');
		await expect(page).toHaveURL(/#1\./);
		const cut = fragmentOf(page);
		await slider(page, 'End of route').press('PageDown');
		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '4.2 km');

		// What the address bar or a link does with a link to the same page: a new fragment, and no new page.
		await page.evaluate((fragment) => {
			location.hash = fragment;
		}, cut);

		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '4.7 km');
		await page.goBack();
		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '4.2 km');
		await page.goForward();
		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '4.7 km');
		await page.reload();
		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '4.7 km');
	});

	test('opens the hike as shared when its address holds an edit it cannot read', async ({
		page
	}) => {
		await openEditor(page, '9.x.ABC');

		await expect(page.getByRole('alert')).toHaveText(
			'The edit in this link couldn’t be read, so the hike opens as it was shared.'
		);
		await expect(slider(page, 'End of route')).toHaveAttribute('aria-valuetext', '5.3 km');
		await expect(page).toHaveURL(new RegExp(`/${WALK.id}/edit$`));
	});

	test('pulls the line through a spot it is dragged to, and keeps hold of it', async ({ page }) => {
		await openEditor(page);
		const before = await legPoints(page, 'solid');

		await pressLine(page, 0.3);

		const spot = marker(page, 'Spot the line is pulled through');
		await expect(spot).toBeVisible();
		await expect(pickedLine(page)).toHaveCount(1);
		await dragMarker(page, 'Spot the line is pulled through', { x: 40, y: -40 });

		await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
		await expect.poll(() => legPoints(page, 'solid')).not.toEqual(before);
		await expect(spot).toBeVisible();

		await page.getByRole('button', { name: 'Let Go' }).click();
		await expect(spot).toHaveCount(0);
		await expect(hikeLine(page)).toHaveCount(1);
	});

	test('pulls the line again each time the arrow keys move the spot, which keeps the keyboard', async ({
		page
	}) => {
		await openEditor(page);
		await pressLine(page, 0.3);
		const spot = marker(page, 'Spot the line is pulled through');
		const finding = page.getByRole('status').filter({ hasText: 'Finding a path…' });
		await spot.focus();

		await page.keyboard.press('Shift+ArrowRight');
		await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
		await expect(finding).toHaveCount(0);
		await expect(spot).toBeFocused();
		const once = fragmentOf(page);
		await page.keyboard.press('Shift+ArrowRight');

		await expect.poll(() => fragmentOf(page)).not.toBe(once);
		await expect(finding).toHaveCount(0);
		await expect(spot).toBeFocused();
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => fragmentOf(page)).toBe(once);
	});

	test('keeps Download GPX in sight as the editor opens in a wide window', async ({
		page
	}, testInfo) => {
		test.skip(testInfo.project.name !== 'desktop', 'A phone’s sheet opens part way.');
		await openEditor(page);

		await expect(page.getByRole('button', { name: 'Download GPX' })).toBeInViewport({ ratio: 1 });
	});
});
