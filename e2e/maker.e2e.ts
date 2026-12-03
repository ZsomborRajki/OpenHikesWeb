import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './support/app.ts';
import {
	alternatives,
	dragStop,
	legLine,
	legPoints,
	mapSurface,
	pressAlternative,
	pressLine,
	pressMap,
	stop,
	stops
} from './support/map.ts';
import { failTrailSquares, mendTrailSquares } from './support/tiles.ts';

/**
 * Trails in the maker's address: three stops along the golden walk, its
 * first two, and the two ends of a leg the router finds a second way for.
 * Every one lies on the golden squares, so each leg is routed over them.
 */
const WALK_STOPS = '1..opsg7CojpxY4-Jn1e3-JnlS';
const WALK_START = '1..opsg7CojpxY4-Jn1e';
const ACROSS_THE_HILL = '1..21oi7C6ou2YhqQo8nB';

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
		await expect(page.getByText(/^About \d+ hr \d+ min$/)).toBeVisible();
		await expect(page.getByRole('slider', { name: 'Position along the hike' })).toBeVisible();
	});

	test('dashes a leg while its path is found', async ({ page }) => {
		const held = Promise.withResolvers<undefined>();
		await page.route('https://tiles.openhikes.app/routing-*/**', async (route) => {
			await held.promise;
			await route.fallback();
		});
		await openTrail(page, WALK_START);

		await expect(legLine(page, 'shortDashes')).toHaveCount(1);
		await expect(page.getByRole('status').filter({ hasText: 'Finding a path…' })).toBeVisible();

		held.resolve(undefined);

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

	test('puts a stop into the leg whose line is clicked', async ({ page }) => {
		await openTrail(page, WALK_START);
		await expect.poll(() => legPoints(page, 'solid')).toEqual([74]);
		const before = fragmentOf(page);

		await pressLine(page, 0.5);

		await expect(stops(page)).toHaveCount(3);
		await expect(stop(page, 'Stop 2')).toBeVisible();
		await expect.poll(async () => (await legPoints(page, 'solid')).length).toBe(2);
		expect(fragmentOf(page)).not.toBe(before);
	});

	test('moves a stop where it is dragged, and routes its legs again', async ({ page }) => {
		await openTrail(page, WALK_STOPS);
		await expect.poll(() => legPoints(page, 'solid')).toEqual([74, 80]);
		const before = await stop(page, 'Stop 2').boundingBox();

		await dragStop(page, 'Stop 2', { x: 40, y: 30 });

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

	test('puts a stop in the middle of the map by Enter on it', async ({ page }) => {
		await openTrail(page);

		await mapSurface(page).focus();
		await page.keyboard.press('Enter');

		await expect(stop(page, 'Stop 1, Start')).toBeVisible();
		await expect(stopRows(page)).toHaveText([/Start/, /Choose Destination/]);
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

	test('closes the route into a loop with Back to Start, and opens it again', async ({ page }) => {
		await openTrail(page, WALK_STOPS);

		await page.getByRole('button', { name: 'Back to Start' }).click();

		await expect(page.getByText(/^The whole loop, [\d.]+ km$/)).toBeVisible();
		await expect(stop(page, 'Stop 3')).toBeVisible();
		await expect(page).toHaveURL(/#1\.l\./);
		await expect.poll(async () => (await legPoints(page, 'solid')).length).toBe(3);

		await page.getByRole('button', { name: 'Remove the Way Back' }).click();

		await expect(stop(page, 'Stop 3, Destination')).toBeVisible();
		await expect(page).toHaveURL(/#1\.\./);
	});

	test('draws every leg straight with Follow Paths off', async ({ page }) => {
		await openTrail(page, WALK_STOPS);
		await expect.poll(() => legPoints(page, 'solid')).toEqual([74, 80]);

		await page.getByRole('switch', { name: 'Follow Paths' }).click();

		await expect.poll(() => legPoints(page, 'solid')).toEqual([2, 2]);
		await expect(legLine(page, 'shortDashes')).toHaveCount(0);
		await expect(legLine(page, 'longDashes')).toHaveCount(0);
		await expect(page).toHaveURL(/#1\.s\./);
	});

	test('takes a gray way it is offered when it is clicked', async ({ page }) => {
		await openTrail(page, ACROSS_THE_HILL);
		await expect(alternatives(page)).toHaveCount(1);
		await expect.poll(() => legPoints(page, 'solid')).toEqual([216]);

		await pressAlternative(page);

		await expect.poll(() => legPoints(page, 'solid')).toEqual([118]);
		await expect(alternatives(page)).toHaveCount(1);
	});

	test('says so when the trails cannot be read, and tries again', async ({ page }) => {
		await page.clock.install();
		await failTrailSquares(page);
		await openTrail(page, WALK_START);

		await expect(
			page.getByRole('status').filter({ hasText: 'OpenStreetMap trails unavailable' })
		).toBeVisible();
		await expect(legLine(page, 'longDashes')).toHaveCount(1);

		await mendTrailSquares(page);
		// A square that failed is left alone for a minute, as the app leaves one.
		await page.clock.fastForward('01:01');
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
		await expect(page.getByText('Click the map to add a stop.', { exact: false })).toBeVisible();

		await pressMap(page, 0.3, 0.3);
		await pressMap(page, 0.7, 0.6);

		await expect(stops(page)).toHaveCount(2);
		await expect(page).toHaveURL(/#1\.\.[\w-]+$/);
		const fragment = fragmentOf(page);

		await page.reload();

		await expect(stops(page)).toHaveCount(2);
		expect(fragmentOf(page)).toBe(fragment);
	});

	test('asks before it starts over, then forgets the trail and its address', async ({ page }) => {
		await openTrail(page, WALK_STOPS);

		await page.getByRole('button', { name: 'Start Over' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Keep Drawing' }).click();

		await expect(stops(page)).toHaveCount(3);

		await page.getByRole('button', { name: 'Start Over' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Start Over' }).click();

		await expect(stops(page)).toHaveCount(0);
		await expect(page).toHaveURL(/\/make$/);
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
