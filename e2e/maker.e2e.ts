import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './support/app.ts';
import {
	alternatives,
	crosshair,
	dragMarker,
	legLine,
	legPoints,
	mapSurface,
	pressAlternative,
	pressLine,
	pressMap,
	stop,
	takeMarker,
	stops
} from './support/map.ts';
import { failTrailSquares, holdTrailSquares, mendTrailSquares } from './support/tiles.ts';

/**
 * Trails in the maker's address: three stops along the golden walk, its
 * first two, and the two ends of a leg the router finds a second way for.
 * Every one lies on the golden squares, so each leg is routed over them.
 */
const WALK_STOPS = '1..opsg7CojpxY4-Jn1e3-JnlS';
const WALK_START = '1..opsg7CojpxY4-Jn1e';
const ACROSS_THE_HILL = '1..21oi7C6ou2YhqQo8nB';
/** The walk's first two stops joined straight, so their leg runs through the middle of their frame. */
const WALK_START_STRAIGHT = '1.s.opsg7CojpxY4-Jn1e';

/** Opens the maker on the trail `fragment` holds, and waits for its title. */
async function openTrail(page: Page, fragment = ''): Promise<void> {
	await page.goto(fragment === '' ? '/make' : `/make#${fragment}`);
	await expect(page.getByRole('heading', { name: 'New Trail', level: 1 })).toBeVisible();
}

/** The fragment of the page's address, without its "#". */
function fragmentOf(page: Page): string {
	return new URL(page.url()).hash.slice(1);
}

/** The rows of the route's stops, in order, open fields included. */
function stopRows(page: Page): Locator {
	return page
		.getByRole('region', { name: 'Stops' })
		.getByRole('list')
		.first()
		.getByRole('listitem');
}

/** The text of whatever has the focus. */
function focusedText(page: Page): Promise<string> {
	return page.evaluate(() => document.activeElement?.textContent ?? '');
}

test.describe('the trail maker', () => {
	test('draws a trail from its address, each leg along the paths, and adds up its walk', async ({
		page
	}) => {
		await openTrail(page, WALK_STOPS);

		await expect(stops(page)).toHaveCount(3);
		await expect(stop(page, 'Stop 2')).toHaveText('2');
		await expect.poll(() => legPoints(page, 'solid')).toEqual([74, 80]);
		await expect(stopRows(page)).toHaveText([
			/^1\s*SalzAlpenSteig/,
			/^2\s*Rauchbichl/,
			/^3\s*Destination/
		]);
		await expect(page.getByRole('definition')).toHaveText(['3.4 km', '216 m', '166 m']);
		await expect(page.getByText(/^About \d+ hrs? \d+ mins?$/)).toBeVisible();
		await expect(page.getByRole('slider', { name: 'Position along the trail' })).toBeVisible();
	});

	test('dashes a leg while its path is found, and says so in its row', async ({ page }) => {
		const release = await holdTrailSquares(page);
		await openTrail(page, WALK_START);

		await expect(legLine(page, 'shortDashes')).toHaveCount(1);
		await expect(page.getByRole('status').filter({ hasText: 'Finding a path…' })).toBeVisible();
		await expect(stopRows(page).nth(1)).toContainText('Finding a path…');

		release();

		await expect.poll(() => legPoints(page, 'solid')).toEqual([74]);
		await expect(legLine(page, 'shortDashes')).toHaveCount(0);
	});

	test('puts a stop down where the map is clicked, at the end of the route', async ({ page }) => {
		await openTrail(page, WALK_START);
		await expect.poll(() => legPoints(page, 'solid')).toEqual([74]);

		await pressMap(page, 0.5, 0.08);

		await expect(stops(page)).toHaveCount(3);
		await expect(stop(page, 'Stop 3, Destination')).toHaveText('3');
		await expect(stopRows(page)).toHaveCount(3);
	});

	test('puts a stop into the leg whose line is clicked, where the click was', async ({ page }) => {
		await openTrail(page, WALK_START);
		await expect.poll(() => legPoints(page, 'solid')).toEqual([74]);
		const before = fragmentOf(page);

		const clicked = await pressLine(page, 0.5, 7);

		await expect(stops(page)).toHaveCount(3);
		const pin = await stop(page, 'Stop 2').boundingBox();
		const middle = {
			x: (pin?.x ?? 0) + (pin?.width ?? 0) / 2,
			y: (pin?.y ?? 0) + (pin?.height ?? 0) / 2
		};
		// Within the pixel the click was rounded to, and seven pixels from the line.
		expect(Math.hypot(middle.x - clicked.x, middle.y - clicked.y)).toBeLessThan(1.5);
		await expect.poll(async () => (await legPoints(page, 'solid')).length).toBe(2);
		expect(fragmentOf(page)).not.toBe(before);
	});

	test('moves a stop where it is dragged, and routes its legs again', async ({ page }) => {
		await openTrail(page, WALK_STOPS);
		await expect.poll(() => legPoints(page, 'solid')).toEqual([74, 80]);
		const before = await stop(page, 'Stop 2').boundingBox();

		await dragMarker(page, 'Stop 2', { x: 40, y: 30 });

		await expect
			.poll(async () => (await stop(page, 'Stop 2').boundingBox())?.x)
			.toBeCloseTo((before?.x ?? 0) + 40, 0);
		await expect(page).not.toHaveURL(new RegExp(`#${WALK_STOPS}$`));
		await expect.poll(async () => (await legPoints(page, 'solid')).length).toBe(2);
		await expect(legLine(page, 'shortDashes')).toHaveCount(0);
	});

	test('moves a stop by the arrow keys, which keeps it focused', async ({ page }) => {
		await openTrail(page, WALK_STOPS);
		await expect.poll(() => legPoints(page, 'solid')).toEqual([74, 80]);
		const pin = stop(page, 'Stop 2');
		const before = await pin.boundingBox();

		await pin.focus();
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('Shift+ArrowDown');

		await expect
			.poll(async () => (await pin.boundingBox())?.x)
			.toBeCloseTo((before?.x ?? 0) + 10, 0);
		await expect
			.poll(async () => (await pin.boundingBox())?.y)
			.toBeCloseTo((before?.y ?? 0) + 50, 0);
		await expect(pin).toBeFocused();
		await expect(page).not.toHaveURL(new RegExp(`#${WALK_STOPS}$`));
	});

	test('keeps a stop the arrow keys move inside what the panel leaves uncovered', async ({
		page
	}) => {
		await openTrail(page, WALK_STOPS);
		const pin = stop(page, 'Stop 2');

		await pin.focus();
		for (let press = 0; press < 30; press++) await page.keyboard.press('Shift+ArrowUp');

		await expect.poll(async () => (await pin.boundingBox())?.y).toBeGreaterThanOrEqual(0);
		await expect(pin).toBeInViewport();
		await expect(pin).toBeFocused();
	});

	test('puts a stop in the middle of the map by Enter on it, where a ring marks the spot', async ({
		page
	}) => {
		await openTrail(page);

		await mapSurface(page).focus();
		await expect(crosshair(page)).toBeVisible();
		const ring = await crosshair(page).boundingBox();
		await page.keyboard.press('Enter');

		const pin = await stop(page, 'Stop 1, Start').boundingBox();
		expect((pin?.x ?? 0) + (pin?.width ?? 0) / 2).toBeCloseTo(
			(ring?.x ?? 0) + (ring?.width ?? 0) / 2,
			0
		);
		await expect(stop(page, 'Stop 1, Start')).toBeVisible();
		await expect(stopRows(page)).toHaveText([/Start/, /Choose Destination/]);
	});

	test('puts a stop into the leg under the ring by Enter, as a click there would', async ({
		page
	}) => {
		await openTrail(page, WALK_START_STRAIGHT);
		await expect(stops(page)).toHaveCount(2);

		await mapSurface(page).focus();
		const ring = await crosshair(page).boundingBox();
		await page.keyboard.press('Enter');

		await expect(stops(page)).toHaveCount(3);
		const inserted = await stop(page, 'Stop 2').boundingBox();
		const middle = (box: typeof ring) => [
			(box?.x ?? 0) + (box?.width ?? 0) / 2,
			(box?.y ?? 0) + (box?.height ?? 0) / 2
		];
		const [[x, y], [ringX, ringY]] = [middle(inserted), middle(ring)];
		expect(x).toBeCloseTo(ringX ?? 0, 0);
		expect(y).toBeCloseTo(ringY ?? 0, 0);
	});

	test('takes a stop out, and moves one up and down the route', async ({ page }) => {
		await openTrail(page, WALK_STOPS);
		await expect(stopRows(page)).toHaveText([/SalzAlpenSteig/, /Rauchbichl/, /Destination/]);

		await page.getByRole('button', { name: 'Remove Stop 2' }).click();

		await expect(stops(page)).toHaveCount(2);
		await expect(stopRows(page)).toHaveText([/SalzAlpenSteig/, /Destination/]);

		await page.getByRole('button', { name: 'Move Start Down' }).click();

		await expect(stopRows(page)).toHaveText([/^1\s*Start/, /^2\s*SalzAlpenSteig/]);
		await expect(page.getByRole('button', { name: 'Move Start Up' })).toBeDisabled();
	});

	test('keeps the keyboard on a stop’s buttons as it moves the stop and takes stops out', async ({
		page
	}) => {
		await openTrail(page, WALK_STOPS);
		await expect(stopRows(page)).toHaveText([/SalzAlpenSteig/, /Rauchbichl/, /Destination/]);

		await page.getByRole('button', { name: 'Move Start Down' }).focus();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('button', { name: 'Move Stop 2 Down' })).toBeFocused();
		await page.keyboard.press('Enter');

		await expect(stopRows(page)).toHaveText([/^1\s*Rauchbichl/, /^2/, /^3\s*SalzAlpenSteig/]);
		await expect(page.getByRole('button', { name: 'Move Destination Up' })).toBeFocused();

		await page.getByRole('button', { name: 'Remove Stop 2' }).focus();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('button', { name: 'Remove Destination' })).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('button', { name: 'Remove Start' })).toBeFocused();
		await page.keyboard.press('Enter');

		await expect(stops(page)).toHaveCount(0);
		await expect(page.getByRole('region', { name: 'Stops' })).toBeFocused();
	});

	test('closes the route into a loop with Back to Start, and opens it again', async ({ page }) => {
		await openTrail(page, WALK_STOPS);

		await page.getByRole('button', { name: 'Back to Start' }).focus();
		await page.keyboard.press('Enter');

		await expect(page.getByText(/^The whole loop, [\d.]+ km$/)).toBeVisible();
		await expect(stop(page, 'Stop 3')).toBeVisible();
		await expect(page).toHaveURL(/#1\.l\./);
		await expect.poll(async () => (await legPoints(page, 'solid')).length).toBe(3);
		await expect(page.getByRole('button', { name: 'Remove the Way Back' })).toBeFocused();

		await page.keyboard.press('Enter');

		await expect(stop(page, 'Stop 3, Destination')).toBeVisible();
		await expect(page).toHaveURL(/#1\.\./);
		await expect(page.getByRole('button', { name: 'Back to Start' })).toBeFocused();
	});

	test('draws every leg straight with Follow Paths off', async ({ page }) => {
		await openTrail(page, WALK_STOPS);
		await expect.poll(() => legPoints(page, 'solid')).toEqual([74, 80]);

		await page.getByRole('switch', { name: 'Follow Paths' }).click();

		await expect.poll(() => legPoints(page, 'solid')).toEqual([2, 2]);
		// Named from the trails read before the switch was turned off.
		await expect(stopRows(page)).toHaveText([/SalzAlpenSteig/, /Rauchbichl/, /Destination/]);
		await expect(legLine(page, 'shortDashes')).toHaveCount(0);
		await expect(legLine(page, 'longDashes')).toHaveCount(0);
		await expect(page).toHaveURL(/#1\.s\./);
	});

	test('takes a way it is offered when it is clicked, or chosen by its button', async ({
		page
	}) => {
		await openTrail(page, ACROSS_THE_HILL);
		await expect(alternatives(page)).toHaveCount(1);
		await expect.poll(() => legPoints(page, 'solid')).toEqual([216]);

		await pressAlternative(page);

		await expect.poll(() => legPoints(page, 'solid')).toEqual([118]);
		await expect(alternatives(page)).toHaveCount(1);

		const way = page.getByRole('button', { name: /^Take the [\d.]+ km Way to Destination$/ });
		await way.focus();
		await page.keyboard.press('Enter');

		await expect.poll(() => legPoints(page, 'solid')).toEqual([216]);
		await expect(way).toBeFocused();
	});

	test('says so when the trails cannot be read, and tries again at once', async ({ page }) => {
		await failTrailSquares(page);
		await openTrail(page, WALK_START);

		await expect(
			page.getByRole('status').filter({ hasText: 'OpenStreetMap trails unavailable' })
		).toBeVisible();
		await expect(stopRows(page).nth(1)).toContainText('OpenStreetMap trails unavailable');
		await expect(legLine(page, 'longDashes')).toHaveCount(1);

		await mendTrailSquares(page);
		await page.getByRole('button', { name: 'Try Again' }).click();

		await expect.poll(() => legPoints(page, 'solid')).toEqual([74]);
		await expect(page.getByRole('button', { name: 'Try Again' })).toHaveCount(0);
	});

	test('downloads the trail as a GPX file, under the name it is given', async ({ page }) => {
		await openTrail(page, WALK_STOPS);
		await expect(page.getByRole('definition')).toHaveText(['3.4 km', '216 m', '166 m']);

		await page.getByRole('button', { name: 'Download GPX' }).click();
		const dialog = page.getByRole('dialog', { name: 'Name Your Trail' });
		await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveAttribute(
			'placeholder',
			/^Trail, /
		);
		await dialog.getByRole('textbox', { name: 'Name' }).fill('Over the Rauchbichl');
		const downloading = page.waitForEvent('download');
		await dialog.getByRole('button', { name: 'Download' }).click();
		const download = await downloading;

		expect(download.suggestedFilename()).toBe('Over the Rauchbichl.gpx');
		const contents = await readFile(await download.path(), 'utf8');
		expect(contents).toContain('<name>Over the Rauchbichl</name>');
		expect(contents.match(/<trkpt /g)).toHaveLength(153);
		expect(contents.match(/<ele>/g)).toHaveLength(153);
		expect(contents).not.toContain('<wpt ');
		await expect(dialog).toBeHidden();
	});

	test('keeps the trail in the address, and draws it again on a reload', async ({ page }) => {
		await openTrail(page);
		await expect(page.getByText(/(click|tap) the map to add a stop/)).toBeVisible();

		await pressMap(page, 0.3, 0.3);
		await pressMap(page, 0.7, 0.6);

		await expect(stops(page)).toHaveCount(2);
		await expect(page).toHaveURL(/#1\.\.[\w-]+$/);
		const fragment = fragmentOf(page);

		await page.reload();

		await expect(stops(page)).toHaveCount(2);
		expect(fragmentOf(page)).toBe(fragment);
	});

	test('draws the trail in the address again on the way back to it', async ({ page }) => {
		await openTrail(page, WALK_START);
		await expect.poll(() => legPoints(page, 'solid')).toEqual([74]);
		await pressMap(page, 0.5, 0.08);
		await expect(stops(page)).toHaveCount(3);
		await expect(page).not.toHaveURL(new RegExp(`#${WALK_START}$`));
		const fragment = fragmentOf(page);

		await page.getByRole('link', { name: 'Shared Hikes' }).click();
		await expect(page).not.toHaveURL(/\/make/);
		await page.goBack();

		await expect(stops(page)).toHaveCount(3);
		expect(fragmentOf(page)).toBe(fragment);
		await page.goForward();
		await page.goBack();
		await expect(stops(page)).toHaveCount(3);
	});

	test('draws another trail’s link opened in the same tab, and the one before it on the way back', async ({
		page
	}) => {
		await openTrail(page, WALK_START);
		await expect(stops(page)).toHaveCount(2);

		// What the address bar or a link does with a link to the same page: a new fragment, and no new page.
		await page.evaluate((fragment) => {
			location.hash = fragment;
		}, WALK_STOPS);

		await expect(stops(page)).toHaveCount(3);
		await expect.poll(() => legPoints(page, 'solid')).toEqual([74, 80]);
		await page.goBack();
		await expect(stops(page)).toHaveCount(2);
		await page.goForward();
		await expect(stops(page)).toHaveCount(3);

		await pressMap(page, 0.5, 0.08);
		await expect(stops(page)).toHaveCount(4);
		await page.reload();
		await expect(stops(page)).toHaveCount(4);
	});

	test('starts over in one step and leaves browser history to the browser', async ({ page }) => {
		await page.goto('/');
		await openTrail(page, WALK_STOPS);
		await page.getByRole('button', { name: 'Start Over' }).press('Enter');
		await expect(stops(page)).toHaveCount(0);
		await expect(page).toHaveURL(/\/make$/);
		await expect.poll(() => focusedText(page)).toContain('Zoom in to where you’ll walk');
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => fragmentOf(page)).toBe(WALK_STOPS);
		await page.getByRole('button', { name: 'Redo' }).click();
		await expect(page).toHaveURL(/\/make$/);
		await page.goBack();
		await expect(page).toHaveURL('/');
		await page.goForward();
		await expect(page).toHaveURL(/\/make$/);
		await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
	});

	test('deletes a focused pin or row and leaves the name field its own shortcuts', async ({
		page
	}) => {
		await openTrail(page, WALK_STOPS);
		await stop(page, 'Stop 2').press('Delete');
		await expect(stops(page)).toHaveCount(2);
		await expect(page.getByRole('button', { name: 'Remove Destination' })).toBeFocused();
		await page.keyboard.press('Meta+z');
		await expect(stops(page)).toHaveCount(3);
		await page.keyboard.press('Meta+Shift+z');
		await expect(stops(page)).toHaveCount(2);
		await page.getByRole('button', { name: 'Download GPX' }).click();
		const name = page.getByRole('textbox', { name: 'Name' });
		await name.fill('Track');
		await name.press('Control+z');
		await name.press('Delete');
		await expect(name).toBeFocused();
		await name.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await page.keyboard.press('Control+z');
		await expect(stops(page)).toHaveCount(3);
		await page.keyboard.press('Control+Shift+z');
		await expect(stops(page)).toHaveCount(2);
		await page.getByRole('button', { name: 'Move Start Down' }).press('Delete');
		await expect(stops(page)).toHaveCount(1);
	});

	test('drops a pending drag when undo or redo restores a stop with the same id', async ({
		page
	}) => {
		await openTrail(page, WALK_START_STRAIGHT);
		const pin = stop(page, 'Stop 1, Start');
		await pin.press('Shift+ArrowRight');
		await expect.poll(() => fragmentOf(page)).not.toBe(WALK_START_STRAIGHT);
		const moved = fragmentOf(page);
		const before = await pin.boundingBox();
		const release = await takeMarker(page, 'Stop 1, Start', { x: 40, y: 30 });
		await expect.poll(() => pin.boundingBox()).not.toEqual(before);
		await page.keyboard.press('Control+z');
		await expect.poll(() => fragmentOf(page)).toBe(WALK_START_STRAIGHT);
		await release();
		await expect(page.getByRole('button', { name: 'Redo' })).toBeEnabled();
		const drop = await takeMarker(page, 'Stop 1, Start', { x: 30, y: 20 });
		await page.keyboard.press('Control+Shift+z');
		await expect.poll(() => fragmentOf(page)).toBe(moved);
		await drop();
		await page.keyboard.press('Control+z');
		await expect.poll(() => fragmentOf(page)).toBe(WALK_START_STRAIGHT);
	});

	test('puts a dragged pin back on Escape without spending an Undo', async ({ page }) => {
		await openTrail(page, WALK_STOPS);
		const pin = stop(page, 'Stop 2');
		await pin.hover();
		const box = await pin.boundingBox();
		if (!box) throw new Error('No stop on the map.');
		await page.mouse.down();
		await page.mouse.move(box.x + 50, box.y + 55, { steps: 5 });
		await expect.poll(async () => (await pin.boundingBox())?.x).not.toBe(box.x);
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await expect.poll(() => pin.boundingBox()).toEqual(box);
		await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
	});

	test('rings the Follow Paths switch when the keyboard reaches it, on or off', async ({
		page,
		browserName
	}) => {
		await openTrail(page, WALK_STOPS);
		const follow = page.getByRole('switch', { name: 'Follow Paths' });

		await follow.focus();
		// WebKit uses Option-Tab to include native checkboxes in keyboard navigation.
		const option = browserName === 'webkit' ? 'Alt+' : '';
		await page.keyboard.press(option + 'Shift+Tab');
		await page.keyboard.press(option + 'Tab');

		await expect(follow).toBeFocused();
		await expect(follow).toBeChecked();
		await expect(follow).toHaveCSS('outline-style', 'solid');
		await expect(follow).toHaveCSS('outline-width', '3px');
		await expect(follow).not.toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
		await follow.press('Space');
		await expect(follow).not.toBeChecked();
		await page.keyboard.press('Control+z');
		await expect(follow).toBeChecked();
		await expect(follow).toBeFocused();
	});

	test('says so when its address holds no trail it can read, and starts empty', async ({
		page
	}) => {
		await openTrail(page, '9.x.ABC');

		await expect(page.getByRole('alert')).toHaveText(
			'The trail in this link couldn’t be read, so the map starts empty.'
		);
		await expect(stops(page)).toHaveCount(0);
	});
});
