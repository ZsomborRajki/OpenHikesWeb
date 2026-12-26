import { readFile } from 'node:fs/promises';
import { expect, test } from './support/app.ts';
import { draftFragment, readDraftFragment } from '../src/lib/maker/draft-link.ts';

const hut = {
	name: 'Richterhütte',
	latitude: 47.124152,
	longitude: 12.134024,
	id: 'w25439465',
	kind: 'hut'
};
const village = { name: 'Krimml', latitude: 47.22, longitude: 12.18, id: 'n31', kind: 'village' };
const crossing = draftFragment({
	stops: [
		{ ...hut, longitude: 12.132 },
		{ ...hut, longitude: 12.136 }
	],
	returnsToStart: false,
	startIsOpen: false,
	followsPaths: false
});
test('a keyboard search fills the selected end first and returns to a village without a map press', async ({
	page
}) => {
	await page.route('**/api/search', (route) =>
		route.fulfill({
			json: { places: [route.request().postData()?.includes('Rich') ? hut : village], trails: [] }
		})
	);
	await page.goto('/make');
	const field = page.getByRole('dialog').getByRole('combobox');
	for (const [button, query] of [
		['Choose Destination', 'Rich'],
		['Choose Start', 'Krim'],
		['Add Stop', 'Krim']
	] as const) {
		const target = page.getByRole('button', { name: button, exact: true });
		await target.press('Enter');
		await expect(field).toBeFocused();
		await field.fill(query);
		await expect(page.getByRole('listbox').getByRole('option')).toBeVisible();
		await field.press('ArrowDown');
		await field.press('Enter');
		await expect(field).toHaveCount(0);
	}
	const rows = page
		.getByRole('region', { name: 'Stops' })
		.getByRole('list')
		.first()
		.getByRole('listitem');
	await expect(rows).toHaveText([/Krimml/, /Richterhütte/, /Krimml/]);
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(rows).toHaveCount(2);
	await page.getByRole('button', { name: 'Redo' }).click();
	await expect(rows).toHaveCount(3);
	await page.getByRole('button', { name: 'Download GPX' }).click();
	const pending = page.waitForEvent('download');
	await page.getByRole('dialog').getByRole('button', { name: 'Download' }).click();
	const text = await readFile(await (await pending).path(), 'utf8');
	expect(text.match(/<wpt /gu)).toHaveLength(2);
	expect(text).toContain('<name>Krimml</name>');
	expect(text).toContain('<name>Richterhütte</name>');
	const asked: string[] = [];
	const held = Promise.withResolvers<undefined>();
	await page.route('**/api/search/square', async (route) => {
		asked.push(route.request().postData() ?? '');
		await held.promise;
		await route.fulfill({
			json: [
				{
					name: village.name,
					kind: village.kind,
					latitude: village.latitude,
					longitude: village.longitude
				}
			]
		});
	});
	await page.reload();
	await page.getByRole('button', { name: 'Download GPX' }).click();
	const submit = page.getByRole('dialog').getByRole('button', { name: 'Download' });
	await expect(submit).toBeDisabled();
	await expect(page.getByText('Looking up stop names…')).toBeVisible();
	held.resolve(undefined);
	await expect(submit).toBeEnabled();
	const next = page.waitForEvent('download');
	await submit.click();
	const after = await readFile(await (await next).path(), 'utf8');
	expect(after).toContain('<name>Richterhütte</name>');
	expect(after).toContain('<name>Krimml</name>');
	expect(asked).toEqual(['{"square":"q548x768"}']);
	await expect(rows).toHaveText([/Krimml/, /Richterhütte/, /Krimml/]);
});

test('a hut card previews the leg under the pin and only its confirmation adds a stop', async ({
	page
}) => {
	await page.goto('/make#' + crossing);
	await page.getByRole('button', { name: 'Search This Area' }).click();
	const pin = page.getByRole('button', { name: /Richterhütte on the map/ });
	await expect(pin).toBeVisible();
	await page.getByText('Filter by kind').click();
	const kind = page.getByRole('checkbox', { name: 'Alpine hut' });
	await kind.uncheck();
	await expect(pin).toHaveCount(0);
	await kind.check();
	await pin.click();
	const card = page.getByRole('dialog', { name: hut.name });
	await expect(card).toContainText('between stops 1 and 2');
	expect(new URL(page.url()).hash).toBe('#' + crossing);
	await card.getByRole('button', { name: 'Add Stop' }).click();
	const rows = page
		.getByRole('region', { name: 'Stops' })
		.getByRole('list')
		.first()
		.getByRole('listitem');
	await expect(rows).toHaveCount(3);
	await expect(rows.nth(1)).toContainText(hut.name);
	await page.getByRole('button', { name: 'Remove Stop 2' }).click();
	await expect(page.getByRole('button', { name: 'Remove Destination' })).toBeFocused();
	await page.getByRole('button', { name: 'Download GPX' }).click();
	await page.getByText(/Nearby waypoints/).click();
	await page.getByRole('checkbox', { name: /Richterhütte/ }).check();
	const pending = page.waitForEvent('download');
	await page.getByRole('dialog').getByRole('button', { name: 'Download' }).click();
	expect(await readFile(await (await pending).path(), 'utf8')).toContain(
		'<name>Richterhütte</name>'
	);
});

test('coordinates stay local and a cancelled search returns to its row', async ({ page }) => {
	const requests: string[] = [];
	await page.route('**/api/search', (route) => {
		requests.push(route.request().postData() ?? '');
		return route.fulfill({ status: 429 });
	});
	await page.goto('/make');
	const choose = page.getByRole('button', { name: 'Choose Start' });
	await choose.click();
	const field = page.getByRole('dialog').getByRole('combobox');
	await field.fill('47.63, unknown');
	await expect(page.getByText(/Enter latitude and longitude, like/)).toBeVisible();
	await field.fill('47° 30′ 00″ N, 12° 15′ 00″ E');
	await expect(page.getByRole('listbox').getByRole('option')).toBeVisible();
	await field.press('Escape');
	await field.press('Escape');
	await expect(choose).toBeFocused();
	await choose.click();
	await field.fill('Krimml');
	await expect(page.getByText(/Too many searches/)).toBeVisible();
	expect(requests).toHaveLength(1);
	await field.fill('47.5, 12.25');
	await page.getByRole('listbox').getByRole('option').click();
	await expect(page.getByRole('button', { name: 'Choose Destination' })).toBeFocused();
	expect(readDraftFragment(new URL(page.url()).hash)).toMatchObject({
		link: { stops: [{ latitude: 47.5, longitude: 12.25 }] }
	});
});

test('My Location asks once on demand and a late answer after cancel cannot add a stop', async ({
	page
}) => {
	await page.addInitScript(() => {
		let calls = 0;
		Object.defineProperty(navigator, 'geolocation', {
			value: {
				getCurrentPosition: (success: PositionCallback, failure: PositionErrorCallback) => {
					calls++;
					document.documentElement.dataset.calls = String(calls);
					if (calls === 1) {
						failure({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError);
						return;
					}
					const answer = () =>
						success({
							coords: { latitude: 47, longitude: 12, accuracy: 50 }
						} as GeolocationPosition);
					if (calls === 2) window.addEventListener('release', answer, { once: true });
					else answer();
				}
			}
		});
	});
	await page.goto('/make');
	const choose = page.getByRole('button', { name: 'Choose Destination' });
	await choose.press('Enter');
	const here = page.getByRole('dialog').getByRole('button', { name: 'My Location' });
	await expect(here).toHaveAccessibleDescription(/trail link and GPX file/);
	await here.click();
	await expect(page.getByText(/Allow location access/)).toBeVisible();
	await here.click();
	await expect(here).toBeDisabled();
	await page.getByRole('button', { name: 'Cancel' }).click();
	await expect(choose).toBeFocused();
	await page.evaluate(() => window.dispatchEvent(new Event('release')));
	await expect(choose).toBeVisible();
	await choose.press('Enter');
	await here.click();
	await expect(page).toHaveURL(/#1\.o\./);
	await expect(page.locator('html')).toHaveAttribute('data-calls', '3');
	await page.reload();
	await expect(choose).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Choose Start' })).toBeVisible();
	await expect(page.locator('html')).not.toHaveAttribute('data-calls', /./);
});

test('a stalled tile leaves time to recover all named stops without a warning', async ({
	page
}) => {
	await page.addInitScript(() => {
		const tileLimit = new AbortController();
		const timeout = AbortSignal.timeout.bind(AbortSignal);
		AbortSignal.timeout = (ms) => (ms === 6000 ? tileLimit.signal : timeout(ms));
		window.addEventListener('expire-tile', () => tileLimit.abort(), { once: true });
	});
	const pending = Promise.withResolvers<undefined>();
	const started = Promise.withResolvers<undefined>();
	await page.route('https://tiles.openhikes.app/places-*/**/*.bin', async (route) => {
		started.resolve(undefined);
		await pending.promise;
		await route.abort();
	});
	await page.route('**/api/search/square', (route) => route.fulfill({ json: [village, hut] }));
	const link = draftFragment({
		stops: [village, hut],
		returnsToStart: false,
		startIsOpen: false,
		followsPaths: false
	});
	try {
		await page.goto('/make#' + link);
		await started.promise;
		await page.getByRole('button', { name: 'Download GPX' }).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog.getByText('Looking up stop names…')).toBeVisible();
		await page.evaluate(() => window.dispatchEvent(new Event('expire-tile')));
		await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
		await expect(dialog.getByRole('checkbox', { name: /waypoints are missing/ })).toHaveCount(0);
		const stops = page.getByRole('region', { name: 'Stops' });
		await expect(stops).toContainText('Richterhütte');
		await expect(stops).toContainText('Krimml');
	} finally {
		pending.resolve(undefined);
	}
});

test('an unavailable name square requires an explicit download choice', async ({ page }) => {
	await page.route('**/api/search/square', (route) => route.fulfill({ status: 503 }));
	await page.goto('/make#' + crossing);
	await page.getByRole('button', { name: 'Download GPX' }).click();
	const submit = page.getByRole('dialog').getByRole('button', { name: 'Download' });
	await expect(submit).toBeDisabled();
	await page.getByRole('checkbox', { name: /waypoints are missing/ }).check();
	await expect(submit).toBeEnabled();
});

test('more than 200 named stops require acknowledgment and are all kept', async ({ page }) => {
	const rows = Array.from({ length: 201 }, (_, i) => ({
		latitude: 47.2,
		longitude: 12.1 + i / 10000,
		name: 'Village ' + String(i),
		kind: 'village'
	}));
	await page.route('**/api/search/square', (route) => route.fulfill({ json: rows }));
	await page.goto(
		'/make#' +
			draftFragment({ stops: rows, returnsToStart: false, startIsOpen: false, followsPaths: false })
	);
	await page.getByRole('button', { name: 'Download GPX' }).click();
	const dialog = page.getByRole('dialog');
	const submit = dialog.getByRole('button', { name: 'Download' });
	const warning = dialog.getByRole('checkbox', { name: /Download all 201 waypoints/ });
	await expect(warning).toBeVisible();
	await expect(submit).toBeDisabled();
	await warning.check();
	const next = page.waitForEvent('download');
	await submit.click();
	expect((await readFile(await (await next).path(), 'utf8')).match(/<wpt /gu)).toHaveLength(201);
});

test('recovering a named stop changes a drawing once and saves its waypoint', async ({ page }) => {
	// The local places tiles already identify the hut. Exercise name recovery alone.
	await page.route('https://tiles.openhikes.app/places-*/**/*.bin', (route) => route.abort());
	const link = draftFragment({
		stops: [village, hut],
		returnsToStart: false,
		startIsOpen: false,
		followsPaths: false
	});
	const save = page.getByRole('button', { name: 'Save', exact: true });
	const open = page.getByRole('link', { name: 'Open in My Hikes' });
	await page.goto('/make#' + link);
	await save.click();
	await expect(open).toBeVisible();
	const unnamed = await open.getAttribute('href');
	await page.route('**/api/search/square', (route) => route.fulfill({ json: [hut] }));
	await page.reload();
	await expect(page.getByRole('region', { name: 'Stops' })).toContainText(hut.name);
	await save.click();
	await expect(open).toBeVisible();
	const named = await open.getAttribute('href');
	expect(named).not.toEqual(unnamed);
	await page.reload();
	await expect(open).toHaveAttribute('href', named ?? '', { timeout: 15000 });
	await open.click();
	await expect(page.getByRole('region', { name: 'Places', exact: true })).toContainText(hut.name);
});
