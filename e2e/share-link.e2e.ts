import { walk } from '#lib/library/library.fixtures.ts';
import { parseShareDocument } from '#lib/hikes/share-document.ts';
import { documentDigest } from '#lib/hikes/link-id.ts';
import { writeLink } from '../src/worker/link-writer.ts';
import { CountingLimiter, MemoryBucket, sha256 } from '../src/worker/worker.fixtures.ts';
import { savedHikes } from './support/saved-hikes.ts';
import { violations } from './support/accessibility.ts';
import { expect, test } from './support/app.ts';

// Even a synthetic bearer should never be part of a trace.
test.use({ trace: 'off' });
test('the browser publishes a walk and a new tab can withdraw it', async ({ page, context }) => {
	const links = new MemoryBucket();
	const worker = { links, digest: sha256, limiter: new CountingLimiter(60) };
	await context.route('**/api/hikes/*', async (route) => {
		const req = route.request();
		const id = req.url().split('/').at(-1) ?? '';
		if (req.method() === 'GET')
			return route.fulfill({ contentType: 'application/json', body: links.objects.get(id) ?? '' });
		const headers = await req.allHeaders();
		const body = req.postData();
		// Chromium adds Content-Length on the wire, after Playwright interception.
		if (body !== null) headers['content-length'] ??= String(new TextEncoder().encode(body).length);
		const request = new Request(req.url(), { method: req.method(), headers, body });
		const { status } = await writeLink(id, request, worker);
		expect(status).toBe(body === null ? 204 : 201);
		await route.fulfill({ status });
	});
	let statusAvailable = false;
	await context.route('**/api/hikes/*/status', async (route) => {
		if (!statusAvailable) return route.fulfill({ status: 503 });
		const id = new URL(route.request().url()).pathname.split('/').at(-2) ?? '';
		const body = links.objects.get(id);
		const digest = body ? await documentDigest(body, sha256) : null;
		return route.fulfill({ json: { linkId: id, digest } });
	});
	const hike = walk();
	await savedHikes(page, [hike]);
	await page.getByRole('link', { name: /Thumsee Loop/ }).click();
	await expect(page).toHaveURL(/\/hikes\/.+/);
	const address = page.url();
	await page.getByRole('button', { name: 'Share Link' }).press('Enter');
	const credit = page.getByLabel('Credit name', { exact: false });
	const flags = '🇭🇺'.repeat(32);
	await credit.fill(flags + '🇭🇺');
	await page.getByRole('button', { name: 'Create Link' }).press('Enter');
	await expect(page.getByText(/Shorten or retype the credit name/)).toBeFocused();
	expect(links.objects.size).toBe(0);
	await credit.fill(flags);
	await page.getByLabel(/Include hike/).check();
	await page.getByLabel(/Include available/).check();
	await page.getByRole('button', { name: 'Create Link' }).press('Enter');
	await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible();
	expect(await violations(page)).toEqual([]);
	const [id] = links.objects.keys();
	const read = parseShareDocument(links.objects.get(id ?? '') ?? '');
	expect(read.ok && read.hike.figures).toEqual(hike.figures);
	expect(read.ok && read.hike.sharedBy).toBe(flags);
	await page.getByRole('dialog').getByRole('link').click();
	await expect(page).toHaveURL(new RegExp('/' + String(id) + '$'));
	await expect(page.getByRole('heading', { name: hike.title, level: 1 })).toBeVisible();
	await page.close();
	const next = await context.newPage();
	await next.goto(address);
	await next.getByRole('button', { name: 'Share Link' }).click();
	const qr = next.getByRole('img', { name: /QR code/ });
	const show = next.getByRole('button', { name: 'Show Link' });
	await expect(show).toBeVisible();
	await expect(qr).toHaveCount(0);
	await show.press('Enter');
	await expect(next.getByText('Check the connection, then try again.')).toBeFocused();
	await expect(qr).toHaveCount(0);
	statusAvailable = true;
	await show.press('Enter');
	await expect(qr).toBeVisible();
	await next.getByRole('button', { name: 'Close', exact: true }).click();
	links.objects.set(id ?? '', '');
	await next.getByRole('button', { name: 'Share Link' }).click();
	await show.press('Enter');
	await expect(next.getByText(/Withdrawal pending/)).toBeVisible();
	await expect(qr).toHaveCount(0);
	await next.getByLabel('Credit name', { exact: false }).fill(flags + '🇭🇺');
	await next.getByRole('button', { name: 'Stop Sharing' }).press('Enter');
	await expect(next.getByText(/Link stopped/)).toBeFocused();
	expect(links.objects.get(id ?? '')).toBe('');
});

test('a protected backup can withdraw an uncertain upload after loss of local storage', async ({
	page,
	context
}) => {
	const links = new MemoryBucket();
	const worker = { links, digest: sha256, limiter: new CountingLimiter(60) };
	await context.route('**/api/hikes/*', async (route) => {
		const req = route.request();
		const headers = await req.allHeaders();
		const body = req.postData();
		if (body !== null) headers['content-length'] ??= String(new TextEncoder().encode(body).length);
		const { status } = await writeLink(
			req.url().split('/').at(-1) ?? '',
			new Request(req.url(), { method: req.method(), headers, body }),
			worker
		);
		if (status === 201) return route.abort();
		return route.fulfill({ status });
	});
	await savedHikes(page, [walk()]);
	await page.getByRole('link', { name: /Thumsee Loop/ }).click();
	await page.getByRole('button', { name: 'Share Link' }).click();
	await page.getByRole('button', { name: 'Create Link' }).click();
	await expect(page.getByText(/Publication unconfirmed/)).toBeVisible();
	await expect(page.getByRole('button', { name: 'Create Link' })).toBeDisabled();
	await page.getByRole('button', { name: 'Close', exact: true }).click();
	await page.getByRole('button', { name: 'My Hikes', exact: true }).click();
	const lock = page.getByLabel('Backup passphrase');
	await expect(lock).toHaveAccessibleDescription(/same passphrase to restore this ZIP/);
	await lock.fill('sample phrase');
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Back Up My Hikes' }).click();
	const path = await (await download).path();
	await page.goto('/');
	await page.evaluate(
		() =>
			new Promise<void>((resolve, reject) => {
				const request = indexedDB.deleteDatabase('openhikes-library');
				request.onsuccess = () => resolve();
				request.onerror = () => reject(new Error('Failed to clear test storage'));
			})
	);
	await page.goto('/hikes');
	await page.getByLabel('Backup passphrase').fill('sample phrase');
	await expect(page.getByRole('button', { name: 'Restore' })).toBeEnabled();
	await page.getByLabel('Backup ZIP').setInputFiles(path);
	await expect(page.getByText(/Restore complete/)).toBeVisible();
	await page.getByRole('checkbox', { name: /Thumsee/ }).check();
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Undo Delete' })).toBeVisible();
	expect([...links.objects.values()]).toEqual(['']);
});
