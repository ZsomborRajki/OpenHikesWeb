import type { Locator } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { expect, test } from './support/app.ts';
import { chooseFile, driveThenWalk, dropFile, loopFile } from './support/files.ts';
import { dragMarker, legPoints, marker } from './support/map.ts';

/** Where the middle of `locator` is on the page. */
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
	const box = await locator.boundingBox();
	if (box === null) throw new Error('It is not on the page.');
	return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

test.describe('Edit a GPX File', () => {
	test('says what it is for until a file is chosen, and edits the file chosen', async ({
		page
	}) => {
		await page.goto('/edit');
		await expect(page.getByRole('heading', { name: 'Edit a GPX File', level: 1 })).toBeVisible();
		await expect(page.getByText('The file stays on this device')).toBeVisible();

		await chooseFile(page, await loopFile());

		await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();
		await expect(page.getByText('From the file “thumsee-loop.gpx”.')).toBeFocused();
		await expect(page.getByText('Save or download this track before leaving')).toBeVisible();
		await expect(marker(page, 'End handle on the map')).toBeVisible();
		await expect.poll(() => legPoints(page, 'solid')).toEqual([49]);
		await expect(page.getByText('Worked out for the route in the file')).toBeVisible();

		await page.getByRole('slider', { name: 'End of route' }).press('PageDown');

		await expect(page.getByText('Worked out for the edited route')).toBeVisible();
		await expect(page).toHaveURL(/\/edit$/);
		await page.getByRole('button', { name: 'Download GPX' }).click();
		const downloading = page.waitForEvent('download');
		await page.getByRole('dialog').getByRole('button', { name: 'Download' }).click();
		const download = await downloading;
		expect(download.suggestedFilename()).toBe('Thumsee Loop.gpx');
		const contents = await readFile(await download.path(), 'utf8');
		expect(contents.match(/<trkpt /g)?.length).toBeLessThan(49);
		// A recording leaves still a recording, its first point when it was walked.
		expect(contents.match(/<time>/g)?.length).toBe(contents.match(/<trkpt /g)?.length);
		expect(contents).toContain('<time>2026-06-12T07:30:00.000Z</time>');
	});

	test('offers a drop only where a pointer can make one', async ({ page }, testInfo) => {
		await page.goto('/edit');
		const purpose = page.getByText(/^Choose a GPX file/);

		await expect(purpose).toBeVisible();
		if (testInfo.project.name === 'phone') await expect(purpose).not.toContainText('drop');
		else await expect(purpose).toContainText('or drop one anywhere on this page');
	});

	test('edits a file dropped anywhere on the page', async ({ page }) => {
		await page.goto('/edit');

		await dropFile(page, await loopFile());

		await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();
		await expect(page.getByText('From the file “thumsee-loop.gpx”.')).toBeVisible();
	});

	test('says why a file is no line to edit, and what to do next', async ({ page }) => {
		await page.goto('/edit');

		await chooseFile(page, {
			name: 'walk.kml',
			mimeType: 'application/vnd.google-earth.kml+xml',
			text: '<kml xmlns="http://www.opengis.net/kml/2.2"><Document/></kml>'
		});

		await expect(page.getByRole('alert')).toHaveText(
			'This file isn’t a GPX file. Choose a file ending in .gpx, as hiking apps export them.'
		);
		await expect(page.getByRole('heading', { name: 'Edit a GPX File', level: 1 })).toBeVisible();

		await chooseFile(page, { name: 'notes.gpx', mimeType: 'text/plain', text: 'Not XML at all' });

		await expect(page.getByRole('alert')).toContainText('This file couldn’t be read.');

		await chooseFile(page, {
			name: 'empty.gpx',
			mimeType: 'application/gpx+xml',
			text: '<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"></gpx>'
		});

		await expect(page.getByRole('alert')).toContainText('has no track or route in it to edit');
	});

	test('offers each line of a file of several, one at a time, each keeping its edit', async ({
		page
	}) => {
		const loop = await loopFile();
		const twice = loop.text.replace(
			'</trk>',
			'</trk>\n  <trk>\n    <name>Second Day</name>\n    <trkseg>\n      <trkpt lat="47.7165" lon="12.8661"/>\n      <trkpt lat="47.7216" lon="12.8504"/>\n    </trkseg>\n  </trk>'
		);
		await page.goto('/edit');

		await chooseFile(page, { ...loop, text: twice });

		const track = page.getByRole('combobox', { name: 'Track' });
		const end = page.getByRole('slider', { name: 'End of route' });
		await expect(track).toHaveValue('0');
		await expect.poll(() => legPoints(page, 'solid')).toEqual([49]);
		await end.press('PageDown');
		await expect(end).toHaveAttribute('aria-valuetext', '4.9 kilometres');
		await track.selectOption({ label: 'Second Day' });

		await expect(track).toHaveValue('1');
		await expect.poll(() => legPoints(page, 'solid')).toEqual([2]);
		await track.selectOption({ index: 0 });
		await expect(end).toHaveAttribute('aria-valuetext', '4.9 kilometres');
	});

	test('offers to take off a drive at the start, and keeps the keyboard on the cut it made', async ({
		page
	}) => {
		await page.goto('/edit');

		await chooseFile(page, driveThenWalk());
		const offer = page.getByRole('button', { name: /^Remove [\d.]+ km at the Start$/ });
		await expect(page.getByRole('region', { name: 'Not on Foot' })).toBeVisible();
		await offer.click();

		await expect(offer).toHaveCount(0);
		await expect(page.getByRole('slider', { name: 'Start of route' })).toBeFocused();
		await expect(page.getByRole('slider', { name: 'Start of route' })).not.toHaveAttribute(
			'aria-valuetext',
			'0 metres'
		);
	});

	test('steps a handle on the map along its line by the arrow keys, whichever way the line runs', async ({
		page
	}) => {
		await page.goto('/edit');
		// Due north, so the line runs up and down the map.
		await chooseFile(page, driveThenWalk());
		const end = page.getByRole('slider', { name: 'End of route' });
		const handle = marker(page, 'End handle on the map');
		const share = async () =>
			Number(await end.getAttribute('aria-valuenow')) /
			Number(await end.getAttribute('aria-valuemax'));

		await handle.focus();
		await page.keyboard.press('ArrowLeft');
		await expect.poll(share).toBeCloseTo(0.98, 3);
		await page.keyboard.press('Shift+ArrowDown');
		await expect.poll(share).toBeCloseTo(0.88, 3);
		await page.keyboard.press('ArrowRight');

		await expect.poll(share).toBeCloseTo(0.9, 3);
		await expect(handle).toBeFocused();
	});

	test('puts a handle let go past its line’s end back on the end', async ({ page }) => {
		await page.goto('/edit');
		await chooseFile(page, driveThenWalk());
		const start = marker(page, 'Start handle on the map');
		const before = await centerOf(start);

		// South, past where the line begins.
		await dragMarker(page, 'Start handle on the map', { x: 0, y: 60 });

		await expect.poll(() => centerOf(start)).toEqual(before);
		await expect(page.getByRole('slider', { name: 'Start of route' })).toHaveAttribute(
			'aria-valuetext',
			'0 metres'
		);
	});

	test.describe('on a device in Budapest', () => {
		test.use({ timezoneId: 'Europe/Budapest' });

		test('reads a time with no zone on the device’s clock, and downloads it in UTC', async ({
			page
		}) => {
			const loop = await loopFile();
			await page.goto('/edit');

			// The walk's times as an exporter that leaves the zone out writes them: two hours on, in Budapest.
			const local = loop.text.replaceAll(
				/T(\d\d):(\d\d:\d\d)\.000Z</g,
				(_, hour: string, rest: string) => `T${String(Number(hour) + 2).padStart(2, '0')}:${rest}<`
			);
			await chooseFile(page, { ...loop, text: local });
			await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();
			await page.getByRole('button', { name: 'Download GPX' }).click();
			const downloading = page.waitForEvent('download');
			await page.getByRole('dialog').getByRole('button', { name: 'Download' }).click();

			const contents = await readFile(await (await downloading).path(), 'utf8');
			expect(local).toContain('<time>2026-06-12T11:30:00</time>');
			expect(contents).toContain('<time>2026-06-12T07:30:00.000Z</time>');
			expect(contents).toContain('<time>2026-06-12T09:30:00.000Z</time>');
		});
	});

	test('opens another file over the one being edited', async ({ page }) => {
		await page.goto('/edit');
		await chooseFile(page, await loopFile());
		await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();

		await chooseFile(page, { ...(await loopFile()), name: 'again.gpx' }, 'Open Another File');

		await expect(page.getByText('From the file “again.gpx”.')).toBeVisible();
	});
});
