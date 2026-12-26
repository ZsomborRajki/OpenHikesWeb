import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { jpeg } from '../src/community/offline.fixtures.ts';
import { preview } from '../src/community/submit/preview.fixtures.ts';
import { expect, test } from './support/app.ts';

async function local(page: Page) {
	const stage = await preview();
	const parts: string[] = [];
	await page.route('http://localhost:*/**', async (route) => {
		const input = route.request();
		const data = input.postDataBuffer();
		const request = new Request(input.url(), {
			method: input.method(),
			// Chromium adds Content-Length on the wire, after interception.
			headers: {
				...(await input.allHeaders()),
				...(data ? { 'Content-Length': String(data.length) } : {})
			},
			...(data ? { body: new Uint8Array(data) } : {})
		});
		const path = new URL(request.url).pathname;
		if (path.includes('/parts/')) parts.push(path);
		const response = await stage.handle(request);
		await route.fulfill({
			status: response.status,
			headers: Object.fromEntries(response.headers),
			body: Buffer.from(await response.arrayBuffer())
		});
	});
	await page.goto('/');
	return { ...stage, parts };
}

async function choose(page: Page) {
	await page.getByLabel('Credit name').fill('Eva');
	await page
		.getByLabel('Choose up to')
		.setInputFiles({ name: 'sample.jpg', mimeType: 'image/jpeg', buffer: await jpeg(64) });
	await page.getByLabel('Latitude').fill('47.5');
	await page.getByLabel('Longitude').fill('10');
	await page.getByRole('button', { name: 'Review selection' }).press('Enter');
	await expect(page.getByRole('heading', { name: 'Check before sending' })).toBeFocused();
	await expect(page.getByText('47.5, 10', { exact: true })).toBeVisible();
}

test('rehearses a lost part reply and reload, sends only missing parts and withdraws with the saved key', async ({
	page
}) => {
	const { db, env, parts, objects } = await local(page);
	try {
		const create = env.files.create.bind(env.files);
		env.files.create = async (key, part) => {
			await create(key, part);
			throw new Error();
		};
		await expect(page.getByRole('combobox')).toHaveValue('ridge');
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await choose(page);
		await expect(page.getByText(/Notes · None/)).toBeVisible();
		await expect(page.getByText(/Look for the bridge/)).not.toBeVisible();
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		const send = page.getByRole('button', { name: 'Send for review' });
		await send.press('Enter');
		await expect(page.getByRole('alert')).toContainText('Try again');
		expect(parts).toHaveLength(1);
		expect(new TextDecoder().decode(objects.values().next().value?.bytes)).not.toContain(
			'View to the west'
		);
		env.files.create = create;
		await page.reload();
		await expect(page.getByRole('alert')).toContainText('Only missing parts');
		await choose(page);
		await send.click();
		await expect(page.getByRole('status')).toHaveText('Waiting for review');
		expect(parts.map((path) => path.split('/').at(-1))).toEqual(['-1', '0']);
		expect(db.prepare('SELECT notes FROM submissions').all()).toEqual([{ notes: null }]);
		expect(db.prepare('SELECT * FROM notices').all()).toHaveLength(1);
		await page.reload();
		await expect(page.getByRole('status')).toHaveText('Waiting for review');
		await page.getByRole('button', { name: 'Withdraw' }).press('Enter');
		await expect(page.getByRole('status')).toHaveText('Not shared');
		expect(objects.size).toBe(0);
		expect(db.prepare('SELECT * FROM submissions').all()).toHaveLength(0);
	} finally {
		db.close();
	}
});

test('sends chosen notes separately from a contribution with the same author and another bearer', async ({
	page
}) => {
	const { db } = await local(page);
	try {
		await page.getByLabel('Include notes').check();
		await page.getByLabel('Notes', { exact: true }).fill('Leave the gate closed.');
		await page.getByLabel('Email for the reply').fill('test@example.invalid');
		await page.getByLabel('Credit name').fill('Eva');
		await page.getByRole('button', { name: 'Review selection' }).click();
		await expect(page.getByText(/Notes · Leave the gate closed/)).toBeVisible();
		await expect(page.getByText(/Notes · Leave the gate closed/)).toContainText('View to the west');
		const send = page.getByRole('button', { name: 'Send for review' });
		await send.click();
		await expect(page.getByRole('status')).toHaveText('Waiting for review');
		await page.getByRole('combobox').selectOption('lake');
		await expect(page.getByLabel('Include notes')).toBeHidden();
		await choose(page);
		await expect(page.getByText(/No route/)).toBeVisible();
		await send.click();
		await expect(page.getByRole('status')).toHaveText('Waiting for review');
		expect(
			db
				.prepare(
					'SELECT COUNT(DISTINCT id) AS ids,COUNT(DISTINCT author_id) AS authors FROM submissions'
				)
				.get()
		).toEqual({ ids: 2, authors: 1 });
		expect(db.prepare('SELECT email,listing,notes FROM submissions ORDER BY kind').all()).toEqual([
			{ email: 'test@example.invalid', listing: null, notes: 'Leave the gate closed.' },
			{ email: null, listing: 'osm:r/42', notes: null }
		]);
	} finally {
		db.close();
	}
});
