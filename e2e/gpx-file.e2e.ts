import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './support/app.ts';
import { legPoints, marker } from './support/map.ts';

const LOOP = path.join(import.meta.dirname, 'fixtures/thumsee-loop.gpx');

/** A file as the page is handed one: its name, its type and its text. */
interface GivenFile {
	readonly name: string;
	readonly mimeType: string;
	readonly text: string;
}

async function loopFile(): Promise<GivenFile> {
	return {
		name: 'thumsee-loop.gpx',
		mimeType: 'application/gpx+xml',
		text: await readFile(LOOP, 'utf8')
	};
}

/**
 * A recording left running in the car: a kilometer north at 20 m/s, then a
 * kilometer walked on at a little over a meter a second.
 */
function driveThenWalk(): string {
	const start = Date.UTC(2026, 5, 12, 7);
	const points = Array.from({ length: 21 }, (_, index) => {
		const seconds = index <= 10 ? index * 5 : 50 + (index - 10) * 80;
		const time = new Date(start + seconds * 1000).toISOString();
		return `<trkpt lat="${(47.7 + index * 0.0009).toFixed(7)}" lon="12.86"><time>${time}</time></trkpt>`;
	});
	return `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk><trkseg>${points.join('')}</trkseg></trk></gpx>`;
}

/** Chooses `file` with the page's button, as a reader picks one from their files. */
async function chooseFile(
	page: Page,
	file: GivenFile,
	button = 'Choose a GPX File'
): Promise<void> {
	const choosing = page.waitForEvent('filechooser');
	await page.getByRole('button', { name: button }).click();
	await (
		await choosing
	).setFiles({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.text) });
}

/** Drops `file` onto the map, as a reader drags one onto the page. */
async function dropFile(page: Page, file: GivenFile): Promise<void> {
	const dataTransfer = await page.evaluateHandle(({ name, mimeType, text }) => {
		const transfer = new DataTransfer();
		transfer.items.add(new File([text], name, { type: mimeType }));
		return transfer;
	}, file);
	const map = page.getByRole('region', { name: 'Map', exact: true });
	await map.dispatchEvent('dragover', { dataTransfer });
	await map.dispatchEvent('drop', { dataTransfer });
}

test.describe('Edit a GPX File', () => {
	test('says what it is for until a file is chosen, and edits the file chosen', async ({
		page
	}) => {
		await page.goto('/edit');
		await expect(page.getByRole('heading', { name: 'Edit a GPX File', level: 1 })).toBeVisible();
		await expect(page.getByText('nothing is sent anywhere')).toBeVisible();

		await chooseFile(page, await loopFile());

		await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();
		await expect(page.getByText('From the file “thumsee-loop.gpx”.')).toBeFocused();
		await expect(page.getByText('this edit lives only on this page')).toBeVisible();
		await expect(marker(page, 'End handle on the map')).toBeVisible();
		await expect.poll(() => legPoints(page, 'solid')).toEqual([49]);

		await page.getByRole('slider', { name: 'End of route' }).press('PageDown');

		await expect(page).toHaveURL(/\/edit$/);
		await page.getByRole('button', { name: 'Download GPX' }).click();
		const downloading = page.waitForEvent('download');
		await page.getByRole('dialog').getByRole('button', { name: 'Download' }).click();
		const download = await downloading;
		expect(download.suggestedFilename()).toBe('Thumsee Loop.gpx');
		const contents = await readFile(await download.path(), 'utf8');
		expect(contents.match(/<trkpt /g)?.length).toBeLessThan(49);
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

	test('offers each line of a file of several, one at a time', async ({ page }) => {
		const loop = await loopFile();
		const twice = loop.text.replace(
			'</trk>',
			'</trk>\n  <trk>\n    <name>Second Day</name>\n    <trkseg>\n      <trkpt lat="47.7165" lon="12.8661"/>\n      <trkpt lat="47.7216" lon="12.8504"/>\n    </trkseg>\n  </trk>'
		);
		await page.goto('/edit');

		await chooseFile(page, { ...loop, text: twice });

		const track = page.getByRole('combobox', { name: 'Track' });
		await expect(track).toHaveValue('0');
		await expect.poll(() => legPoints(page, 'solid')).toEqual([49]);
		await track.selectOption({ label: 'Second Day' });

		await expect(track).toHaveValue('1');
		await expect.poll(() => legPoints(page, 'solid')).toEqual([2]);
	});

	test('offers to take off a drive at the start, and keeps the keyboard on the cut it made', async ({
		page
	}) => {
		await page.goto('/edit');

		await chooseFile(page, {
			name: 'drive-then-walk.gpx',
			mimeType: 'application/gpx+xml',
			text: driveThenWalk()
		});
		const offer = page.getByRole('button', { name: /^Remove [\d.]+ km at the Start$/ });
		await expect(page.getByRole('region', { name: 'Not on Foot' })).toBeVisible();
		await offer.click();

		await expect(offer).toHaveCount(0);
		await expect(page.getByRole('slider', { name: 'Start of route' })).toBeFocused();
		await expect(page.getByRole('slider', { name: 'Start of route' })).not.toHaveAttribute(
			'aria-valuetext',
			'0 m'
		);
	});

	test('opens another file over the one being edited', async ({ page }) => {
		await page.goto('/edit');
		await chooseFile(page, await loopFile());
		await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();

		await chooseFile(page, { ...(await loopFile()), name: 'again.gpx' }, 'Open Another File');

		await expect(page.getByText('From the file “again.gpx”.')).toBeVisible();
	});
});
