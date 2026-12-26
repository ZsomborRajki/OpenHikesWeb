import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { expect, test, openHike, serveHike, WALK } from './support/app.ts';
import { chooseFile, loopFile } from './support/files.ts';
import { elevationResponse, holdTrailSquares } from './support/tiles.ts';

const add = (page: Page) => page.getByRole('button', { name: 'Add to My Hikes' });
const open = (page: Page) => page.getByRole('link', { name: 'Open in My Hikes' });
const saveEdit = (page: Page) => page.getByRole('button', { name: 'Save as a New Hike' });
const end = (page: Page) => page.getByRole('slider', { name: 'End of route' });
async function reopen(page: Page) {
	await expect(open(page)).toBeFocused();
	await open(page).press('Enter');
	await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible();
}

test('adding a link once updates both tabs and preserves the document after withdrawal', async ({
	page,
	context
}) => {
	const next = await context.newPage();
	await Promise.all([openHike(page), openHike(next)]);
	await expect(add(next)).toBeEnabled();
	await expect(add(page)).toBeEnabled();
	await add(page).press('Enter');
	await expect(open(next)).toBeVisible();
	const address = await open(next).getAttribute('href');
	expect(address).toMatch(/^\/hikes\/[\da-f-]{36}$/);
	await expect(open(page)).toHaveAttribute('href', address ?? '');
	await serveHike(page, WALK.id, 404, '{"problem":"notFound"}');
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Hike Not Found' })).toBeVisible();
	await expect(open(page)).toHaveAttribute('href', address ?? '');
	await expect(page.getByText('Shared by Anna')).toHaveCount(0);
	await expect(page.getByText(WALK.title)).toHaveCount(0);
	await open(page).focus();
	await reopen(page);
	await expect(page.getByText('Shared by Anna')).toBeVisible();
	await expect(page.getByRole('term').filter({ hasText: /^Estimated Max Speed$/ })).toBeVisible();
	await expect(page.getByRole('term').filter({ hasText: /^(Start|End)$/ })).toHaveCount(0);
	await expect(page.getByText(/Clear water/)).toBeVisible();
	await expect(page.getByText('Parking by the Lake', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(add(next)).toBeVisible();
	await page.getByRole('button', { name: 'Undo Delete' }).click();
	await expect(open(next)).toHaveAttribute('href', address ?? '');
});

test('saves a waymark after the heights arrive and keeps a separate edited line', async ({
	page
}) => {
	const release = await elevationResponse(page, false);
	const trail = '/trails#29768@49.35,8.27';
	await page.goto(trail);
	await expect(add(page)).toBeDisabled();
	release();
	await expect(add(page)).toBeEnabled();
	await add(page).press('Enter');
	await reopen(page);
	await expect(page.getByRole('heading', { name: 'On the Trail' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'View on OpenStreetMap' })).toHaveAttribute(
		'href',
		/29768$/
	);
	const downloading = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download GPX' }).click();
	expect(await readFile(await (await downloading).path(), 'utf8')).toContain('<ele>');
	const original = new URL(page.url()).pathname;
	await page.goto(trail);
	await expect(open(page)).toHaveAttribute('href', original);
	await page.getByRole('button', { name: 'Edit Route' }).click();
	await end(page).press('PageDown');
	await saveEdit(page).click();
	await expect(open(page)).toBeVisible();
	await expect(open(page)).not.toHaveAttribute('href', original);
});

test('a drawing waits for routing, retains its address and can be changed after saving', async ({
	page
}) => {
	const save = page.getByRole('button', { name: 'Save', exact: true });
	const release = await holdTrailSquares(page);
	await page.goto('/make#1..opsg7CojpxY4-Jn1e3-JnlS');
	await expect(save).toBeDisabled();
	release();
	await expect(save).toBeEnabled({ timeout: 15000 });
	const draft = page.url();
	await save.press('Enter');
	await expect(open(page)).toBeFocused();
	await expect(page).toHaveURL(draft);
	await page.getByRole('switch', { name: 'Follow Paths' }).click();
	await expect(save).toBeVisible();
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(open(page)).toBeVisible({ timeout: 15000 });
	await open(page).focus();
	await reopen(page);
	await expect(page.getByRole('heading', { name: /^Trail,/ })).toBeVisible();
	await page.goto(draft);
	await expect(open(page)).toBeVisible({ timeout: 15000 });
});

test('a changed shared line saves independently of its source and keeps the attribution', async ({
	page
}) => {
	await openHike(page);
	await page.getByRole('link', { name: 'Edit Route' }).click();
	await end(page).press('PageDown');
	await saveEdit(page).click();
	await expect(open(page)).toBeFocused();
	const edit = page.url();
	await end(page).press('PageDown');
	await expect(saveEdit(page)).toBeEnabled();
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(open(page)).toBeVisible();
	await page.goto(edit);
	await open(page).focus();
	await reopen(page);
	await expect(page.getByText('Shared by Anna')).toBeVisible();
	await page.goto('/' + WALK.id);
	await expect(add(page)).toBeEnabled();
});

test('a quota failure rolls back, then the saved GPX reopens with its times', async ({ page }) => {
	await page.goto('/edit');
	await chooseFile(page, await loopFile());
	await end(page).press('PageDown');
	await page.evaluate(() => {
		// eslint-disable-next-line @typescript-eslint/unbound-method -- Called below on the receiving store.
		const put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = function (value, key) {
			if (this.name === 'details') {
				IDBObjectStore.prototype.put = put;
				throw new DOMException('Full', 'QuotaExceededError');
			}
			return put.call(this, value, key);
		};
	});
	await saveEdit(page).click();
	await expect(page.getByRole('alert')).toContainText('too little space');
	await saveEdit(page).press('Enter');
	await reopen(page);
	const started = await page.evaluate(() =>
		new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
			new Date('2026-06-12T07:30:00Z')
		)
	);
	await expect(page.getByRole('term').filter({ hasText: /^(Start|End)$/ })).toHaveCount(2);
	await expect(page.getByRole('definition').filter({ hasText: started })).toBeVisible();
	await expect(page.getByRole('term').filter({ hasText: /^Max Speed$/ })).toBeVisible();
	const downloading = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download GPX' }).click();
	const saved = await readFile(await (await downloading).path(), 'utf8');
	expect(saved).toContain('<time>2026-06-12T07:30:00.000Z</time>');
	expect(saved.match(/<trkpt /g)?.length).toBeLessThan(49);
});

test('saving a large file never replaces a different track opened while the save is pending', async ({
	page
}) => {
	await page.goto('/edit');
	const points = Array.from(
		{ length: 12000 },
		(_, i) => '<trkpt lat="47.7" lon="' + String(12.8 + i / 1e6) + '"/>'
	).join('');
	const text =
		'<gpx version="1.1"><trk><name>Large</name><trkseg>' + points + '</trkseg></trk></gpx>';
	await chooseFile(page, { name: 'large.gpx', mimeType: 'application/gpx+xml', text });
	await expect(saveEdit(page)).toBeEnabled();
	const release = Promise.withResolvers<undefined>();
	await page.route(/save-worker.*\.js$/, async (route) => {
		await release.promise;
		await route.fallback();
	});
	await saveEdit(page).click();
	await expect(page.getByText('Saving in this browser…')).toBeVisible();
	await chooseFile(page, { ...(await loopFile()), name: 'other.gpx' }, 'Open Another File');
	await expect(page.getByText(/From the file “other.gpx”/)).toBeVisible();
	await expect(saveEdit(page)).toBeEnabled();
	await chooseFile(
		page,
		{ name: 'large.gpx', mimeType: 'application/gpx+xml', text },
		'Open Another File'
	);
	await expect(page.getByText('Saving in this browser…')).toBeVisible();
	await expect(saveEdit(page)).toBeDisabled();
	release.resolve(undefined);
	await expect(open(page)).toBeVisible();
});
test('a failed elevation read cannot create a permanent heightless waymark', async ({ page }) => {
	const release = await elevationResponse(page, true);
	await page.goto('/trails#29768@49.35,8.27');
	release();
	await expect(page.getByText(/Reload the trail to try again/)).toBeVisible();
	await expect(add(page)).toBeDisabled();
	await page.getByRole('button', { name: 'Edit Route' }).click();
	await expect(saveEdit(page)).toBeDisabled();
	await page.goBack();
	await page.unrouteAll({ behavior: 'wait' });
	await page.reload();
	await expect(add(page)).toBeEnabled();
});

test('the same unnamed GPX track under another file name opens its saved copy', async ({
	page
}) => {
	await page.goto('/edit');
	const text =
		'<gpx><trk><trkseg><trkpt lat="47.7" lon="12.8"/><trkpt lat="47.71" lon="12.8"/></trkseg></trk></gpx>';
	const file = { name: 'track.gpx', text, mimeType: 'application/gpx+xml' };
	await chooseFile(page, file);
	await saveEdit(page).click();
	await expect(open(page)).toBeVisible();
	const address = await open(page).getAttribute('href');
	await chooseFile(page, { ...file, name: 'track (1).gpx' }, 'Open Another File');
	await expect(page.getByText('From the file “track (1).gpx”.')).toBeVisible();
	await expect(open(page)).toHaveAttribute('href', address ?? '');
	await chooseFile(
		page,
		{ ...file, text: text.replace('<trk>', '<trk><name>Second</name>') },
		'Open Another File'
	);
	await expect(saveEdit(page)).toBeEnabled();
});

test('a missing link stays missing even without a readable library', async ({ page }) => {
	await page.addInitScript(() =>
		Object.defineProperty(window, 'indexedDB', {
			get() {
				throw new DOMException('Denied', 'SecurityError');
			}
		})
	);
	await serveHike(page, WALK.id, 404, '{"problem":"notFound"}');
	await page.goto('/' + WALK.id);
	await expect(page.getByRole('heading', { name: 'Hike Not Found' })).toBeVisible();
	await expect(open(page)).toHaveCount(0);
	await expect(page.getByRole('alert')).toHaveCount(0);
});
