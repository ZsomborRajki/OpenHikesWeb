import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { expect, test } from './support/app.ts';
import { chooseFile, dropFile, driveThenWalk } from './support/files.ts';
import { walk } from '#lib/library/library.fixtures.ts';
import { savedHikes } from './support/saved-hikes.ts';

async function choose(page: Page, name: string) {
	const event = page.waitForEvent('filechooser');
	await page.getByRole('button', { name, exact: true }).press('Enter');
	return event;
}
async function start(page: Page) {
	await page.goto('/hikes');
	await expect(page.getByRole('button', { name: 'Import GPX Files' })).toBeEnabled();
}
async function dropMany(page: Page) {
	const transfer = await page.evaluateHandle(({ text, mimeType }) => {
		const data = new DataTransfer();
		for (let i = 1; i <= 500; i++) {
			const track = text.replace('<trk>', '<trk><name>Trip ' + String(i) + '</name>');
			data.items.add(new File([track], String(i) + '.gpx', { type: mimeType }));
		}
		return data;
	}, driveThenWalk());
	await page
		.getByRole('region', { name: 'Map', exact: true })
		.dispatchEvent('drop', { dataTransfer: transfer });
	await transfer.dispose();
}

test('imports 500 GPX files without blocking input or drawing a new map for each file', async ({
	page
}) => {
	await start(page);
	await dropMany(page);
	await expect(page.getByRole('button', { name: 'Stop Import' })).toBeVisible();
	await expect(page.getByText('Import complete. 500 added.', { exact: false })).toBeVisible({
		timeout: 25000
	});
	await expect(page.getByRole('checkbox')).toHaveCount(500);
	await expect(page.getByText('500 hikes in this browser.')).toBeVisible();
});

test('stopping retains completed tracks, returns focus and allows another selection', async ({
	page
}) => {
	await start(page);
	await dropMany(page);
	await expect(page.getByText(/Imported [1-9]/)).toBeVisible();
	await page.getByRole('button', { name: 'Stop Import' }).press('Enter');
	const report = page.getByText(/Import stopped\./);
	await expect(report).toBeFocused();
	await expect(report).not.toContainText('500 added.');
	await dropFile(page, driveThenWalk());
	await expect(page.getByText('Import complete. 1 added')).toBeVisible();
});

test('recognizes a renamed editor save, lists refusals and imports both tracks of another file', async ({
	page
}) => {
	const file = driveThenWalk();
	await page.goto('/edit');
	await chooseFile(page, file);
	await page.getByRole('button', { name: 'Save as a New Hike' }).click();
	const saved = page.getByRole('link', { name: 'Open in My Hikes' });
	await expect(saved).toBeVisible();
	const address = await saved.getAttribute('href');
	await start(page);
	const { mimeType, text } = file;
	// The old editor keyed this drawable line as track zero, even
	// when another, undrawable track preceded it.
	const mixed = text.replace('<trk>', '<trk><trkpt lat="47" lon="11"/></trk><trk>');
	const track = text.slice(text.indexOf('<trk>'), text.indexOf('</gpx>'));
	const tracks = ['East', 'West'].map((name) =>
		track.replace('<trk>', '<trk><name>' + name + '</name>')
	);
	await (
		await choose(page, 'Import GPX Files')
	).setFiles([
		{ name: 'other.GPX', mimeType, buffer: Buffer.from(mixed) },
		{ name: 'broken.gpx', mimeType, buffer: Buffer.from('<gpx>') },
		{ name: 'two.gpx', mimeType, buffer: Buffer.from('<gpx>' + tracks.join('') + '</gpx>') }
	]);
	await expect(page.getByText('Import complete. 2 added. 3 skipped')).toBeVisible();
	await page.getByText('Skipped files and tracks').press('Enter');
	await expect(page.getByText(/other.GPX · track 1.*Only one point/)).toBeVisible();
	await expect(page.getByText(/other.GPX · track 2.*Already saved/)).toBeVisible();
	await expect(page.getByText(/broken.gpx.*couldn’t be read/)).toBeVisible();
	await expect(page.getByRole('link', { name: /drive-then-walk/ })).toHaveAttribute(
		'href',
		address ?? ''
	);
	for (const name of [/East/, /West/])
		await expect(page.getByRole('link', { name })).toContainText('2026');
});

test('backs up the entire unfiltered list and refuses a damaged ZIP before adding anything', async ({
	page
}) => {
	await savedHikes(page, [walk(), { ...walk('two'), title: 'Meadow' }]);
	const link = page.getByRole('link', { name: /Meadow/ });
	await expect(link).toBeVisible();
	const address = await link.getAttribute('href');
	await page.getByRole('searchbox').fill('Meadow');
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Back Up My Hikes' }).press('Enter');
	const buffer = await readFile(await (await download).path());
	await page.getByRole('checkbox').check();
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Undo Delete' })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('checkbox')).toHaveCount(1);
	const name = 'Hikes.zip';
	const mimeType = 'application/zip';
	const damage = Buffer.from(buffer);
	damage.writeUInt8(0, damage.indexOf('<trk>'));
	await (await choose(page, 'Restore')).setFiles({ name, mimeType, buffer: damage });
	await expect(page.getByRole('alert')).toContainText('damaged');
	await expect(page.getByRole('checkbox')).toHaveCount(1);
	await (await choose(page, 'Restore')).setFiles({ name, mimeType, buffer });
	const report = page.getByRole('status').filter({ hasText: 'Restore complete.' });
	await expect(report).toHaveText(
		'Restore complete. 1 added. 1 already saved. Local versions kept.'
	);
	await expect(report).toBeVisible();
	await expect(link).toHaveAttribute('href', address ?? '');
	await (await choose(page, 'Restore')).setFiles({ name, mimeType, buffer });
	await expect(report).toHaveText(
		'Restore complete. 0 added. 2 already saved. Local versions kept.'
	);
	await expect(report).toBeVisible();
	await expect(page.getByRole('checkbox')).toHaveCount(2);
});
test('opens a genuine Android library ZIP and retains original geometry', async ({ page }) => {
	await start(page);
	await (await choose(page, 'Restore')).setFiles('src/lib/library/backup/android-v1.zip');
	await expect(page.getByText(/Android import complete. 2 added/)).toBeVisible();
	await expect(page.getByRole('link', { name: /Fő út/ })).toBeVisible();
	await page.getByRole('link', { name: /Forest & Meadow/ }).click();
	await expect(page.getByRole('button', { name: 'Revert to Original' })).toBeVisible();
});

test('chooses a whole folder from the keyboard', async ({ page }) => {
	await start(page);
	await (await choose(page, 'Choose Folder')).setFiles('e2e/fixtures');
	await expect(page.getByText('Import complete. 1 added')).toBeVisible();
	await expect(page.getByRole('checkbox')).toHaveCount(1);
});

test('Back and Forward during import preserve the job and a concurrent editor save wins once', async ({
	page,
	context
}) => {
	const release = Promise.withResolvers<undefined>();
	await page.route(/import-worker.*\.js$/, async (route) => {
		await release.promise;
		await route.fallback();
	});
	const next = await context.newPage();
	await page.goto('/');
	await page.getByRole('link', { name: 'My Hikes' }).click();
	await expect(page.getByRole('button', { name: 'Import GPX Files' })).toBeEnabled();
	const file = driveThenWalk();
	try {
		await dropFile(page, file);
		await expect(page.getByRole('button', { name: 'Stop Import' })).toBeVisible();
		await page.goBack();
		await expect(page.getByRole('link', { name: 'My Hikes' })).toBeVisible();
		await next.goto('/edit');
		await chooseFile(next, { ...file, name: 'winner.gpx' });
		await next.getByRole('button', { name: 'Save as a New Hike' }).click();
		await expect(next.getByRole('link', { name: 'Open in My Hikes' })).toBeVisible();
		await page.goForward();
		await expect(page.getByRole('button', { name: 'Stop Import' })).toBeVisible();
	} finally {
		release.resolve(undefined);
	}
	await expect(page.getByText('Import complete. 0 added. 1 skipped')).toBeVisible();
	await expect(page.getByRole('checkbox')).toHaveCount(1);
	await expect(page.getByRole('link', { name: /winner/ })).toBeVisible();
});

test('Stop interrupts a worker that cannot process another message and retains the live status', async ({
	page
}) => {
	await start(page);
	await page.route(/import-worker.*\.js$/, (route) =>
		route.fulfill({ contentType: 'text/javascript', body: 'self.onmessage = () => {}' })
	);
	await dropFile(page, driveThenWalk());
	const status = await page.getByText('Checked 0 of 1 file.').elementHandle();
	await page.getByRole('button', { name: 'Stop Import' }).press('Enter');
	await expect(page.getByText('Import stopped.')).toBeFocused();
	expect(await status.textContent()).toContain('Import stopped.');
	await expect(page.getByRole('checkbox')).toHaveCount(0);
});

test('Back Up Selection restores only the selected hike after deletion', async ({ page }) => {
	await savedHikes(page, [walk(), { ...walk('two'), title: 'Meadow' }]);
	await page.getByRole('checkbox', { name: /Meadow/ }).check();
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Back Up Selection' }).press('Enter');
	const path = await (await download).path();
	await page.getByRole('checkbox', { name: /Thumsee/ }).check();
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Undo Delete' })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('button', { name: 'Restore' })).toBeEnabled();
	await (await choose(page, 'Restore')).setFiles(path);
	await expect(page.getByText('Restore complete. 1 added. 0 already saved.')).toBeVisible();
	await expect(page.getByRole('checkbox', { name: /Meadow/ })).toBeVisible();
	await expect(page.getByRole('checkbox')).toHaveCount(1);
});

test('a failed second part keeps the incomplete notice and keyboard focus for retry', async ({
	page
}) => {
	await savedHikes(page, [walk()]);
	let call = 0;
	await page.route(/backup-worker.*\.js$/, (route) => {
		const number = ++call;
		return route.fulfill({
			contentType: 'text/javascript',
			body: `self.onmessage = () => {
const call = ${String(number)};
const part={set:'one',number:call===1?1:2,first:call===1?1:2,total:2};
self.postMessage(call===2 ? {status:'failed',problem:'unavailable'} : {status:'download',contents:new Blob(['zip']),count:1,part,remaining:call===1?[{id:'one',revision:'two'}]:undefined});
}`
		});
	});
	const backup = page.getByRole('button', { name: 'Back Up My Hikes' });
	await expect(backup).toBeEnabled();
	await backup.press('Enter');
	const next = page.getByRole('button', { name: 'Download Next ZIP' });
	await next.press('Enter');
	await expect(page.getByText(/Couldn’t download the next ZIP/)).toBeVisible();
	await expect(page.getByText(/Backup incomplete/)).toBeVisible();
	await expect(next).toBeFocused();
	await next.press('Enter');
	await expect(page.getByText(/Set one, part 2/)).toBeFocused();
	await expect(page.getByText(/Backup incomplete/)).toHaveCount(0);
});
