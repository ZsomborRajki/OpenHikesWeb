//
// Every screen, audited by axe. The audit finds what a rule can: missing
// names, bad roles, contrast. What it cannot judge, such as whether a name
// is the right one, the other suites assert by finding controls by role
// and name.
//

import { walk } from '#lib/library/library.fixtures.ts';
import { savedHikes } from './support/saved-hikes.ts';
import { servePhotos } from './support/photos.ts';
import { noon, snapshot } from '../src/lib/hikes/weather.fixtures.ts';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
	expect,
	openHike,
	serveHike,
	test,
	TRAIL,
	WALK,
	WALK_WITHOUT_HEIGHTS
} from './support/app.ts';
import { chooseFile, driveThenWalk } from './support/files.ts';
import { mapSurface, marker, pressLine } from './support/map.ts';
import {
	overlappingRoutes,
	answerDayHikes,
	failTrailSquares,
	holdTrailSquares
} from './support/tiles.ts';

/** Three stops along the golden walk, as the maker's address holds them. */
const WALK_STOPS = '1..opsg7CojpxY4-Jn1e3-JnlS';
/** The two ends of a leg the router finds a second way for. */
const ACROSS_THE_HILL = '1..21oi7C6ou2YhqQo8nB';

/** The golden walk as the GPX file it was shared from. */
const LOOP = path.join(import.meta.dirname, 'fixtures/thumsee-loop.gpx');

/** Opens the golden walk's editor at `fragment`. */
async function openEditor(page: Page, fragment = ''): Promise<void> {
	await serveHike(page, WALK.id, 200, WALK.text);
	await page.goto(`/${WALK.id}/edit${fragment === '' ? '' : `#${fragment}`}`);
	await expect(page.getByRole('heading', { name: 'Edit Route' })).toBeVisible();
}

async function violations(page: Page): Promise<string[]> {
	const { violations: found } = await new AxeBuilder({ page }).analyze();
	return found.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(' ')}`);
}

test.describe('accessibility', () => {
	test('a saved link offers its local copy', async ({ page }) => {
		await openHike(page);
		await page.getByRole('button', { name: 'Add to My Hikes' }).click();
		await expect(page.getByRole('link', { name: 'Open in My Hikes' })).toBeFocused();
		expect(await violations(page)).toEqual([]);
	});
	test('My Hikes with no saved hikes', async ({ page }) => {
		await page.goto('/hikes');
		await expect(page.getByRole('heading', { name: 'No Hikes Yet' })).toBeVisible();
		expect(await violations(page)).toEqual([]);
	});
	test('My Hikes list, selection and saved hike', async ({ page }) => {
		const hike = walk();
		await savedHikes(page, [hike]);
		await page.getByRole('checkbox').check();
		expect(await violations(page)).toEqual([]);
		await page.getByRole('link', { name: new RegExp(hike.title) }).click();
		await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible();
		expect(await violations(page)).toEqual([]);
	});
	test('a photo strip, its pins and the full-screen viewer', async ({ page }) => {
		await servePhotos(page);
		await page.goto('/trails#29768@49.35,8.27');
		const strip = page.getByRole('region', { name: 'Photos Along the Trail' });
		await expect(strip.getByRole('button')).toHaveCount(2);
		expect(await violations(page)).toEqual([]);
		await strip.getByRole('button').first().press('Enter');
		await expect(page.getByRole('dialog', { name: 'Photos' })).toBeVisible();
		expect(await violations(page)).toEqual([]);
	});
	test('distance and temperature settings', async ({ page }) => {
		await openHike(page);
		await page.getByText(/^Units ·/).press('Enter');
		await page
			.getByRole('combobox', { name: 'Distance, elevation, speed and wind' })
			.selectOption('us');
		expect(await violations(page)).toEqual([]);
	});

	test('a stop search with coordinates selected', async ({ page }) => {
		await page.goto('/make');
		await page.getByRole('button', { name: 'Choose Destination' }).press('Enter');
		const field = page.getByRole('dialog').getByRole('combobox');
		await field.fill('47.63, 12.95');
		await field.press('ArrowDown');
		await expect(page.getByRole('listbox').getByRole('option', { selected: true })).toBeVisible();
		expect(await violations(page)).toEqual([]);
	});

	test('a place list, its pins and an unnamed spring card', async ({ page }) => {
		await openHike(page, WALK);
		await page.getByRole('button', { name: 'Places Around Trail' }).click();
		const pin = page.getByRole('button', { name: /Spring on the map/ }).first();
		await expect(pin).toBeVisible();
		expect(await violations(page)).toEqual([]);
		await pin.press('Enter');
		await expect(page.getByRole('dialog', { name: 'Spring' })).toBeVisible();
		expect(await violations(page)).toEqual([]);
	});

	test('a search with a selected option and the resulting place actions', async ({ page }) => {
		await page.goto('/');
		const field = page.getByRole('combobox', { name: 'Search My Hikes, trails and places' });
		await field.fill('47.63, 12.95');
		await field.press('ArrowDown');
		await expect(page.getByRole('listbox').getByRole('option', { selected: true })).toBeVisible();
		expect(await violations(page)).toEqual([]);
		await field.press('Enter');
		await expect(page.getByRole('button', { name: 'Search This Area' })).toBeFocused();
		expect(await violations(page)).toEqual([]);
	});
	test('a forecast, hourly and daily, with an official warning', async ({ page }) => {
		await page.clock.setFixedTime(noon);
		await page.route('**/api/weather', (r) =>
			r.fulfill({
				json: snapshot([
					{
						headline: 'Flood warning',
						issuer: 'NWS',
						expires: noon + 120000,
						area: 'Valley',
						description: 'The river is rising.',
						instruction: 'Move uphill.'
					}
				])
			})
		);
		await openHike(page);
		await page.getByText('Today by the hour').press('Enter');
		await page.getByText('Seven-day forecast').press('Enter');
		expect(await violations(page)).toEqual([]);
	});
	for (const [answer, copy] of [
		['wait', 'Looking for waymarked trails'],
		['empty', 'No waymarked trails'],
		['partial', 'Some trails may be missing'],
		['fail', 'We couldn’t search for trails']
	] as const) {
		test('waymarked trails: ' + answer, async ({ page }) => {
			const release = await answerDayHikes(page, answer);
			await page.goto('/trails');
			await expect(page.getByText(copy)).toBeVisible();
			expect(await violations(page)).toEqual([]);
			release();
		});
	}
	for (const [answer, title] of [
		['wait', 'Opening Trail…'],
		['empty', 'Trail Not Found'],
		['fail', 'Trail Unavailable']
	] as const) {
		test('waymarked trail link: ' + answer, async ({ page }) => {
			const release = await answerDayHikes(page, answer);
			await page.goto('/trails#29768@49.35,8.27');
			await expect(page.getByRole('heading', { name: title })).toBeVisible();
			expect(await violations(page)).toEqual([]);
			release();
		});
	}
	test('an invalid trail address', async ({ page }) => {
		await page.goto('/trails#0@90,190');
		await expect(page.getByRole('heading', { name: 'Invalid Trail Link' })).toBeVisible();
		expect(await violations(page)).toEqual([]);
	});
	test('waymarked trail filters and invalid lengths', async ({ page }) => {
		await page.goto('/trails');
		await page.getByText('Filter and Sort').click();
		await page.getByLabel('Minimum (km)').fill('-4');
		await page.getByRole('button', { name: 'Apply' }).click();
		await expect(page.getByRole('alert')).toBeVisible();
		expect(await violations(page)).toEqual([]);
	});
	test('the list beside a zoomed trail', async ({ page }, info) => {
		test.skip(info.project.name !== 'desktop', 'A phone shows a single column.');
		await page.setViewportSize({ width: 1680, height: 960 });
		await page.goto('/trails');
		await page
			.getByRole('button', { name: /Mühlenweg/ })
			.first()
			.press('Enter');
		await expect(page.getByRole('complementary', { name: 'Trail results' })).toBeVisible();
		const chart = page.getByRole('slider', { name: 'Position along the trail' });
		await chart.press('Home');
		await chart.press('Shift+ArrowRight');
		await chart.press('Enter');
		await expect(page.getByRole('button', { name: 'Reset Zoom' })).toBeVisible();
		expect(await violations(page)).toEqual([]);
	});
	test('waymarked trails, detail, moved map and zoom limit', async ({ page }) => {
		await page.goto('/trails');
		const row = page.getByRole('listitem').first().getByRole('button');
		await expect(row).toBeVisible();
		expect(await violations(page)).toEqual([]);
		await row.click();
		await expect(page.getByRole('link', { name: 'View on OpenStreetMap' })).toBeVisible();
		expect(await violations(page)).toEqual([]);
		await page.getByRole('button', { name: 'Edit Route' }).click();
		await expect(page.getByRole('slider', { name: 'Start of route' })).toBeVisible();
		expect(await violations(page)).toEqual([]);
		await page.goBack();
		await expect(page.getByRole('heading', { name: 'On the Trail' })).toBeVisible();
		await page.goBack();
		await expect(row).toBeFocused();
		const zoom = page.getByRole('button', { name: 'Zoom out' });
		await zoom.click();
		await expect(page.getByRole('button', { name: 'Search This Area' })).toBeVisible();
		expect(await violations(page)).toEqual([]);
		for (let i = 0; i < 4; i++) await zoom.click();
		await expect(page.getByText(/Zoom in to search/)).toBeVisible();
		expect(await violations(page)).toEqual([]);
	});
	test('the front page', async ({ page }) => {
		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Shared Hikes' })).toBeVisible();
		await expect(page.getByRole('img', { name: /^Map scale,/ })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('the map controls, with location refused and then allowed', async ({
		page,
		context,
		browserName
	}) => {
		await openHike(page);
		const locate = page.getByRole('button', { name: 'My Location' });
		await locate.click();
		await expect(page.getByRole('alert')).toContainText('Allow location access');
		expect(await violations(page)).toEqual([]);
		await context.grantPermissions(['geolocation']);
		await context.setGeolocation({ latitude: 47, longitude: 10, accuracy: 50 });
		if (browserName === 'webkit') await page.reload();
		await locate.click();
		await expect(
			page.getByRole('img', { name: 'My Location, accurate to 50 metres' })
		).toBeInViewport();
		expect(await violations(page)).toEqual([]);
	});

	test('a shared walk, with its trail', async ({ page }) => {
		await openHike(page, WALK);
		await expect(page.getByRole('region', { name: 'Trail' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('a shared walk colored by difficulty', async ({ page }) => {
		await openHike(page, WALK);
		await page.getByRole('radio', { name: 'Difficulty' }).click();
		await expect(
			page.getByText('Colors the line by its OpenStreetMap difficulty grade.')
		).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('a shared walk while its difficulty grades are found', async ({ page }) => {
		const release = await holdTrailSquares(page);
		await openHike(page, WALK);
		await page.getByRole('radio', { name: 'Difficulty' }).click();
		await expect(page.getByText('Finding the difficulty grades…')).toBeVisible();

		expect(await violations(page)).toEqual([]);
		release();
	});

	test('a shared walk whose trail cannot be read', async ({ page }) => {
		await failTrailSquares(page);
		await openHike(page, WALK);
		await page.getByRole('radio', { name: 'Difficulty' }).click();
		await expect(
			page.getByText('No OpenStreetMap difficulty grades were found along this hike.')
		).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('a shared walk drawn in its own color', async ({ page }) => {
		await openHike(page, WALK);
		await page.getByRole('radio', { name: 'None' }).click();
		await expect(page.getByRole('radio', { name: 'None' })).toBeChecked();

		expect(await violations(page)).toEqual([]);
	});

	test('a shared walk with no heights', async ({ page }) => {
		await openHike(page, WALK_WITHOUT_HEIGHTS);
		await expect(page.getByRole('region', { name: 'Trail' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('a shared trail', async ({ page }) => {
		await openHike(page, TRAIL);
		await expect(page.getByRole('region', { name: 'Trail' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('a hike on its way', async ({ page }) => {
		const answer = Promise.withResolvers<undefined>();
		await page.route(`**/api/hikes/${WALK.id}`, async (route) => {
			await answer.promise;
			await route.abort();
		});
		await page.goto(`/${WALK.id}`);
		await expect(page.getByRole('heading', { name: 'Opening Hike' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
		answer.resolve(undefined);
	});

	for (const [status, heading] of [
		[404, 'Hike Not Found'],
		[502, 'Hike Can’t Be Shown'],
		[503, 'Hike Not Loaded']
	] as const) {
		test(`a link answered with ${String(status)}`, async ({ page }) => {
			await serveHike(page, WALK.id, status, '{}');
			await page.goto(`/${WALK.id}`);
			await expect(page.getByRole('heading', { name: heading })).toBeVisible();

			expect(await violations(page)).toEqual([]);
		});
	}

	test('the trail maker, with nothing drawn', async ({ page }) => {
		await page.goto('/make');
		await expect(page.getByRole('heading', { name: 'New Trail' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('the trail maker with Draw on', async ({ page }) => {
		await page.goto('/make');
		const draw = page.getByRole('switch', { name: 'Draw', exact: true });
		await draw.click();
		await expect(draw).toBeChecked();
		expect(await violations(page)).toEqual([]);
	});
	test('the trail maker, with a trail drawn and measured', async ({ page }) => {
		await page.goto(`/make#${WALK_STOPS}`);
		await expect(page.getByRole('definition')).toHaveText(['3.4 km', '216 m', '166 m']);

		expect(await violations(page)).toEqual([]);
	});

	test('the trail maker, colored by difficulty', async ({ page }) => {
		await page.goto(`/make#${WALK_STOPS}`);
		await page.getByRole('radio', { name: 'Difficulty' }).click();
		await expect(
			page.getByText('Colors the line by its OpenStreetMap difficulty grade.')
		).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('the trail maker, with another way on offer and the map in the keyboard’s hands', async ({
		page
	}) => {
		await page.goto(`/make#${ACROSS_THE_HILL}`);
		await expect(page.getByRole('button', { name: /^Take the [\d.]+ km Way/ })).toBeVisible();
		await mapSurface(page).focus();

		expect(await violations(page)).toEqual([]);
	});

	test('the trail maker, with a leg whose trails cannot be read', async ({ page }) => {
		await failTrailSquares(page);
		await page.goto(`/make#${WALK_STOPS}`);
		await expect(page.getByRole('button', { name: 'Try Again' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('the trail maker, asking for a trail’s name', async ({ page }) => {
		await page.goto(`/make#${WALK_STOPS}`);
		await page.getByRole('button', { name: 'Download GPX' }).click();
		await expect(page.getByRole('dialog', { name: 'Name Your Trail' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('the trail maker, with an address it cannot read', async ({ page }) => {
		await page.goto('/make#9.x.ABC');
		await expect(page.getByRole('alert')).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('Edit Route on a shared walk, cut', async ({ page }) => {
		await openEditor(page);
		await page.getByRole('slider', { name: 'End of route' }).press('PageDown');
		await expect(page).toHaveURL(/#1\./);

		expect(await violations(page)).toEqual([]);
	});

	test('Edit Route with its Whole Route menu open', async ({ page }) => {
		await openEditor(page);
		await page.getByRole('button', { name: 'Whole Route' }).click();
		await expect(page.getByRole('menuitem', { name: 'Reverse' })).toBeFocused();

		expect(await violations(page)).toEqual([]);
	});

	test('Edit Route with a stretch picked out', async ({ page }) => {
		await openEditor(page);
		await page.getByRole('button', { name: 'Change a Stretch' }).click();
		await expect(page.getByRole('button', { name: 'Follow Trails' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('Edit Route saying the trails cannot be reached', async ({ page }) => {
		await failTrailSquares(page);
		await openEditor(page);
		await page.getByRole('button', { name: 'Change a Stretch' }).click();
		await page.getByRole('button', { name: 'Follow Trails' }).click();
		await expect(page.getByRole('dialog')).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('Edit Route ready to undo Start Over', async ({ page }) => {
		await openEditor(page);
		await page.getByRole('slider', { name: 'Start of route' }).press('PageUp');
		await page.getByRole('button', { name: 'Start Over' }).click();
		await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();

		expect(await violations(page)).toEqual([]);
	});

	test('Edit Route holding the line for a pull', async ({ page }) => {
		await openEditor(page);
		await pressLine(page, 0.3);
		await expect(marker(page, 'Spot the line is pulled through')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Let Go' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('Edit Route asking for the downloaded route’s name', async ({ page }) => {
		await openEditor(page);
		await page.getByRole('button', { name: 'Download GPX' }).click();
		await expect(page.getByRole('dialog', { name: 'Name Your Route' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('Edit Route offering to take a drive off the start', async ({ page }) => {
		await page.goto('/edit');
		await chooseFile(page, driveThenWalk());
		await expect(page.getByRole('region', { name: 'Not on Foot' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('Edit Route with an address it cannot read', async ({ page }) => {
		await openEditor(page, '9.x.ABC');
		await expect(page.getByRole('alert')).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('Edit a GPX File, with no file yet', async ({ page }) => {
		await page.goto('/edit');
		await expect(page.getByRole('heading', { name: 'Edit a GPX File' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('Edit a GPX File, with a file that is no line', async ({ page }) => {
		await page.goto('/edit');
		const choosing = page.waitForEvent('filechooser');
		await page.getByRole('button', { name: 'Choose a GPX File' }).click();
		await (
			await choosing
		).setFiles({ name: 'notes.gpx', mimeType: 'text/plain', buffer: Buffer.from('Not XML') });
		await expect(page.getByRole('alert')).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('Edit a GPX File, editing a file of two tracks', async ({ page }) => {
		const gpx = (await readFile(LOOP, 'utf8')).replace(
			'</trk>',
			'</trk><trk><name>Second Day</name><trkseg><trkpt lat="47.7165" lon="12.8661"/><trkpt lat="47.7216" lon="12.8504"/></trkseg></trk>'
		);
		await page.goto('/edit');
		const choosing = page.waitForEvent('filechooser');
		await page.getByRole('button', { name: 'Choose a GPX File' }).click();
		await (
			await choosing
		).setFiles({ name: 'days.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(gpx) });
		await expect(page.getByRole('combobox', { name: 'Track' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('an address with nothing behind it', async ({ page }) => {
		await page.goto('/plan');
		await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	for (const address of [
		'/privacy/',
		'/terms/',
		'/support/',
		'/el/privacy/',
		'/uk/support/',
		'/about/'
	]) {
		test(`the document at ${address}`, async ({ page }) => {
			await page.goto(address);
			await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

			expect(await violations(page)).toEqual([]);
		});
	}
});

test('Map Modes and a shared way keep the keyboard through route selection and Back', async ({
	page
}) => {
	await overlappingRoutes(page);
	const link = '/trails#search=49.3,8.25,49.4,8.29,49.35,8.27&min=99999';
	await page.goto(link);
	const empty = page.getByText(/No trails match/);
	await expect(empty).toBeVisible();
	const modes = page.getByRole('button', { name: 'Map Modes' });
	await modes.press('Enter');
	const dialog = page.getByRole('dialog');
	const toggle = dialog.getByRole('switch', { name: 'Hiking Routes' });
	await expect(toggle).toBeChecked();
	await expect(dialog.getByRole('link', { name: 'Waymarked Trails' })).toHaveAttribute(
		'href',
		'https://hiking.waymarkedtrails.org/'
	);
	expect(await violations(page)).toEqual([]);
	await toggle.press('Space');
	await expect(toggle).not.toBeChecked();
	await toggle.press('Space');
	await dialog.getByRole('button', { name: 'Done' }).press('Enter');
	await expect(modes).toBeFocused();
	const map = mapSurface(page);
	await map.press('Enter');
	const long = dialog.getByRole('button', { name: /Long Way/ });
	await expect(long).toBeVisible();
	expect(await violations(page)).toEqual([]);
	await long.press('Enter');
	await expect(dialog.getByRole('status')).toContainText('no day hike page');
	expect(await violations(page)).toEqual([]);
	await dialog.getByRole('button', { name: 'Other Routes' }).press('Enter');
	await expect(long).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(map).toBeFocused();
	for (const reload of [false, true]) {
		await map.press('Enter');
		await dialog.getByRole('button', { name: /Mühlenweg/ }).press('Enter');
		const title = page.getByRole('heading', { name: 'Mühlenweg', level: 1 });
		await expect(title).toBeVisible();
		if (reload) {
			await page.reload();
			await expect(title).toBeVisible();
		}
		await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
		await expect(page).toHaveURL(link);
		await expect(empty).toBeVisible();
	}
});
