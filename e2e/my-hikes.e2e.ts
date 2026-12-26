import { readFile } from 'node:fs/promises';
import { walk } from '#lib/library/library.fixtures.ts';
import { gpxDocument } from '#lib/hikes/gpx/gpx-writer.ts';
import { test, expect } from './support/app.ts';
import { savedHikes } from './support/saved-hikes.ts';
import { hikeLine, isolatedDots, loseSketchContext, pressLine } from './support/map.ts';

test('a map press opens a browser copy whose edits and original survive reload', async ({
	page
}) => {
	const hike = walk('private-file.gpx');
	const paths: string[] = [];
	page.on('request', (req) => {
		paths.push(req.url());
	});
	await savedHikes(page, [hike]);
	await expect(page.getByRole('listitem')).toHaveCount(1);
	await pressLine(page, 0.5);
	await expect(page.getByRole('heading', { name: hike.title })).toBeVisible();
	await expect(page).toHaveURL(/\/hikes\/[a-f0-9-]{36}$/);
	expect(
		paths.filter(
			(url) => url.includes('/api/hikes/') || url.includes(hike.id) || url.includes('/hikes/')
		)
	).toEqual([]);
	const button = (name: string) => page.getByRole('button', { name, exact: true });
	await button('Rename').click();
	await page.getByRole('textbox', { name: 'Name' }).fill('North ridge');
	await button('Save').click();
	await expect(page.getByRole('heading', { name: 'North ridge' })).toBeVisible();
	await button('Places Around Trail').click();
	await expect(page.getByText('Filter by kind')).toBeVisible();
	await button('Edit Route').click();
	await button('Whole Route').click();
	await page.getByRole('menuitem', { name: 'Reverse' }).click();
	await button('Save Route').click();
	await expect(button('Revert to Original')).toBeVisible();
	await expect(page.getByText('Filter by kind')).toHaveCount(0);
	await page.reload();
	await button('Places Around Trail').click();
	await expect(page.getByText('Filter by kind')).toBeVisible();
	await button('Revert to Original').click();
	await button('Revert').click();
	await expect(button('Revert to Original')).toHaveCount(0);
	await expect(page.getByText('Filter by kind')).toHaveCount(0);
	const started = page.waitForEvent('download');
	await button('Download GPX').click();
	expect(await readFile(await (await started).path(), 'utf8')).toBe(
		gpxDocument({ ...hike, title: 'North ridge' })
	);
	await button('Delete').click();
	await expect(button('Undo Delete')).toBeFocused();
	await button('Undo Delete').press('Enter');
	await expect(page.getByRole('link', { name: /North ridge/ })).toBeVisible();
});

test('a selection follows the sort and downloads and deletes as a unit', async ({ page }) => {
	await savedHikes(page, [
		{ ...walk(), title: 'Ridge 10' },
		{ ...walk('two'), title: 'Ridge 2' }
	]);
	const checks = page.getByRole('checkbox');
	await checks.first().check();
	await page.getByRole('combobox', { name: 'Sort by' }).selectOption('name');
	await expect(checks.first()).toHaveAccessibleName('Select Ridge 2');
	await expect(checks.last()).toBeChecked();
	await checks.first().press('Space');
	const started = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download GPX' }).click();
	expect((await started).suggestedFilename()).toBe('My Hikes.zip');
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'No Hikes Yet' })).toBeVisible();
	await page.getByRole('button', { name: 'Undo Delete' }).click();
	await expect(checks).toHaveCount(2);
	await expect(page.getByText('Hikes restored.')).toBeFocused();
});

test('a change in another tab blocks both a stale selection and a stale rename', async ({
	page,
	context
}) => {
	const hike = walk();
	await savedHikes(page, [hike, { ...walk('two'), title: 'Another' }]);
	const checks = page.getByRole('checkbox');
	await checks.first().check();
	await checks.last().check();
	const href = await page.getByRole('link', { name: /Thumsee/ }).getAttribute('href');
	if (!href) throw new Error('No saved hike address');
	const other = await context.newPage();
	await other.goto(href);
	await other.getByRole('button', { name: 'Notes', exact: true }).click();
	await other.getByRole('textbox', { name: 'Notes' }).fill('Lunch at the lake');
	await other.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(other.getByText('Lunch at the lake')).toBeVisible();
	await expect(page.getByRole('alert')).toContainText('selection changed');
	await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
	await page.getByRole('button', { name: 'Clear Selection' }).click();
	await page.getByRole('link', { name: /Thumsee/ }).click();
	await page.getByRole('button', { name: 'Rename' }).click();
	await page.getByRole('textbox', { name: 'Name' }).fill('A new name');
	await other.getByRole('button', { name: 'Color', exact: true }).click();
	await other.getByLabel('Route color', { exact: true }).fill('#345678');
	await other.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(other.getByText('Changes saved.')).toBeVisible();
	const map = page.getByRole('region', { name: 'Offline Map', exact: true });
	await expect(map.getByRole('status')).toContainText('The hike or its map changed.');
	await expect(map.getByRole('button', { name: 'Keep Map for This Hike' })).toBeDisabled();
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('Another tab changed');
	await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('A new name');
	await page.reload();
	await expect(page.getByRole('heading', { name: hike.title })).toBeVisible();
	await expect(page.getByText('Lunch at the lake')).toBeVisible();
	await page.getByRole('button', { name: 'Color', exact: true }).click();
	await expect(page.getByLabel('Route color', { exact: true })).toHaveValue('#345678');
});
test('blocked storage has its own recovery path and never looks like an empty library', async ({
	page
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(window, 'indexedDB', {
			get() {
				throw new DOMException('Denied', 'SecurityError');
			}
		});
		Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
	});
	await page.goto('/hikes');
	await expect(page.getByRole('alert')).toContainText('Check storage');
	await page.getByRole('button', { name: 'Try Again' }).click();
	await expect(page.getByRole('heading', { name: 'No Hikes Yet' })).toHaveCount(0);
});

test('a thousand saved hikes scroll to the last row and still open after sorting', async ({
	page
}) => {
	const route = Array.from({ length: 96 }, (_, i) => ({
		latitude: 44 + Math.sin(i / 15) / 50,
		longitude: 10 + i / 1000
	}));
	await savedHikes(page, [{ ...walk(), route, title: 'Footpath' }], 1000);
	const rows = page.getByRole('listitem');
	await expect(rows).toHaveCount(1000, { timeout: 15000 });
	await page.getByRole('combobox', { name: 'Sort by' }).selectOption('name');
	await expect(rows.last()).toContainText('Footpath 1000', { timeout: 15000 });
	const link = rows.last().getByRole('link');
	await rows.last().scrollIntoViewIfNeeded();
	await link.focus();
	await expect(link).toBeInViewport();
	await link.press('Enter');
	await expect(page.getByRole('heading', { name: 'Footpath 1000' })).toBeVisible();
	await page.goBack();
	await expect(link).toBeFocused();
	await expect(link).toBeInViewport();
});

test('search finds a saved name, note or place before the network answers and opens offline', async ({
	page
}) => {
	const hike = walk('private-file.gpx');
	await savedHikes(page, [hike]);
	await expect(page.getByRole('listitem')).toHaveCount(1);
	const requests: string[] = [];
	await page.route('**/api/search', (r) => {
		const body = r.request().postDataJSON() as { q: string };
		requests.push(body.q);
		expect(Object.keys(body).sort()).toEqual(['near', 'q']);
		return r.abort('internetdisconnected');
	});
	const others: string[] = [];
	page.on('request', (req) => {
		const path = new URL(req.url()).pathname;
		if ((path.startsWith('/api/') && path !== '/api/search') || path.includes(hike.id))
			others.push(path);
	});
	await page.getByRole('link', { name: 'Trails', exact: true }).click();
	const field = page.getByRole('combobox', { name: 'Search My Hikes, trails and places' });
	await field.waitFor();
	await page.keyboard.press('/');
	const result = page
		.getByRole('group', { name: 'My Hikes' })
		.getByRole('option', { name: hike.title });
	for (const word of ['Thum', 'afternoon', 'parking']) {
		await field.fill(word);
		await expect(result).toBeVisible();
	}
	await expect(page.getByText(/couldn’t connect/)).toBeVisible();
	await expect(result).toBeVisible();
	expect(requests).toContain('parking');
	expect(requests.every((q) => ['Thum', 'afternoon', 'parking'].includes(q))).toBe(true);
	await field.press('ArrowDown');
	await expect(result).toHaveAttribute('aria-selected', 'true');
	await field.press('Enter');
	await expect(page.getByRole('heading', { name: hike.title })).toBeVisible();
	await expect(page).toHaveURL(/\/hikes\/[a-f0-9-]{36}$/);
	await expect(page.getByRole('region', { name: 'Weather' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Places Around Trail' }).press('Enter');
	await page
		.getByRole('region', { name: 'Find Places' })
		.getByRole('button', { name: /Knogel/ })
		.press('Enter');
	const card = page.getByRole('dialog', { name: 'Knogel' });
	await card.getByRole('button', { name: 'Add to GPX' }).press('Enter');
	await card.press('Escape');
	const pending = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download GPX' }).press('Enter');
	const text = await readFile(await (await pending).path(), 'utf8');
	expect(text).toContain('<name>Knogel</name>');
	expect(text.match(/<wpt /gu)).toHaveLength(3);
	expect(others).toEqual([]);
});

test('the Undo window ends even on another screen', async ({ page }) => {
	await page.clock.install();
	await savedHikes(page, [walk(), { ...walk('two'), title: 'Other' }]);
	await page.getByRole('checkbox').first().check();
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Undo Delete' })).toBeVisible();
	await page.getByRole('link', { name: 'Trails', exact: true }).click();
	await expect(page.getByRole('link', { name: 'My Hikes' })).toBeVisible();
	await page.clock.fastForward(11000);
	await page.getByRole('link', { name: 'My Hikes' }).click();
	await page.getByRole('checkbox').check();
	await expect(page.getByRole('button', { name: 'Undo Delete' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeEnabled();
});

test('filtering notes in My Hikes never sends the search or reuses stale matches', async ({
	page
}) => {
	const calls: string[] = [];
	page.on('request', (req) => {
		if (req.url().includes('/api/') || req.url().includes('privateword')) calls.push(req.url());
	});
	await savedHikes(page, [
		{ ...walk(), title: 'Été', notes: 'privateword' },
		{ ...walk('two'), title: 'Other', places: [] }
	]);
	const field = page.getByRole('searchbox', { name: 'Filter My Hikes' });
	await field.fill('privateword');
	await expect(page.getByRole('listitem')).toHaveCount(1);
	await field.fill('absent');
	await expect(page.getByText(/No matches/)).toBeVisible();
	await field.fill('ete park');
	await expect(page.getByRole('listitem')).toHaveText(/Été/);
	await field.fill('oth');
	await expect(page.getByRole('listitem')).toHaveText(/Other/);
	await field.press('Enter');
	await field.clear();
	await expect(page.getByRole('listitem')).toHaveCount(2);
	expect(calls).toEqual([]);
});

test('isolated fixes between pauses remain selectable without a connecting line', async ({
	page
}) => {
	const hike = {
		...walk(),
		route: [
			{ latitude: 48, longitude: 10 },
			{ latitude: 48, longitude: 10.01, startsSegment: true }
		]
	};
	await savedHikes(page, [hike]);
	await expect(page.getByRole('listitem').locator('path').first()).toHaveAttribute(
		'd',
		/^M[^L]+h0M[^L]+h0$/
	);
	await expect(hikeLine(page)).toHaveAttribute('d', /^M[^L]+h0 M[^L]+h0$/);
	await pressLine(page, 0);
	await expect(page.getByRole('heading', { name: hike.title })).toBeVisible();
});

test('a pending route save accepts no further shortcuts or handle gestures', async ({ page }) => {
	await savedHikes(page, [walk()]);
	await page.getByRole('listitem').getByRole('link').click();
	const button = (name: string) => page.getByRole('button', { name, exact: true });
	await button('Edit Route').click();
	await button('Whole Route').click();
	await page.getByRole('menuitem', { name: 'Reverse' }).click();
	// Hold a real write lock until the page has exercised its pending state.
	await page.evaluate(
		() =>
			new Promise<void>((resolve, reject) => {
				const request = indexedDB.open('openhikes-library');
				request.onerror = () => reject(new Error('Cannot open library'));
				request.onsuccess = () => {
					const db = request.result;
					const table = db.transaction('details', 'readwrite').objectStore('details');
					let hold = true;
					window.addEventListener(
						'release-library',
						() => {
							hold = false;
						},
						{ once: true }
					);
					function keep() {
						if (hold) table.get('wait').onsuccess = keep;
						else db.close();
					}
					keep();
					resolve();
				};
			})
	);
	try {
		await button('Save Route').click();
		await expect(page.getByRole('heading', { name: 'Saving Route…' })).toBeVisible();
		await expect(button('Undo')).toHaveCount(0);
		await expect(button('Start handle on the map')).toHaveCount(0);
		await page.keyboard.press('Control+z');
		await page.keyboard.press('Meta+z');
	} finally {
		await page.evaluate(() => window.dispatchEvent(new Event('release-library')));
	}
	await expect(button('Revert to Original')).toBeVisible();
	await expect(button('Edit Route')).toBeVisible();
});

test('a failed route save returns to the same edit with history and map controls intact', async ({
	page
}) => {
	await savedHikes(page, [walk()]);
	await page.getByRole('listitem').getByRole('link').click();
	const button = (name: string) => page.getByRole('button', { name, exact: true });
	await button('Edit Route').click();
	await button('Whole Route').click();
	await page.getByRole('menuitem', { name: 'Reverse' }).click();
	await page.evaluate(() => {
		const prototype = IDBObjectStore.prototype;
		const descriptor = Object.getOwnPropertyDescriptor(prototype, 'put');
		if (!descriptor) throw new Error('Missing storage operation');
		Object.defineProperty(prototype, 'put', {
			...descriptor,
			value() {
				Object.defineProperty(prototype, 'put', descriptor);
				throw new DOMException('Full', 'QuotaExceededError');
			}
		});
	});
	await button('Save Route').click();
	await expect(page.getByRole('alert')).toContainText('too little space');
	await expect(button('Start handle on the map')).toBeVisible();
	await button('Undo').click();
	await expect(button('Save Route')).toBeDisabled();
	await button('Redo').click();
	await button('Save Route').click();
	await expect(button('Revert to Original')).toBeVisible();
});

test('two isolated GPX points stay visible and clickable among a hundred routes', async ({
	page,
	hasTouch
}) => {
	const walks = Array.from({ length: 100 }, (_, i) => ({
		...walk(String(i)),
		route: [
			{ latitude: 44, longitude: 10 },
			{ latitude: 44, longitude: 10.1 }
		]
	}));
	const dots = {
		...walk('isolated'),
		title: 'Two islands',
		tint: '#ff00ff',
		route: [
			{ latitude: 44.02, longitude: 10.03 },
			{ latitude: 44.02, longitude: 10.07, startsSegment: true }
		]
	};
	await page.emulateMedia({ colorScheme: 'light' });
	await savedHikes(page, [...walks, dots]);
	const border = async () => (await isolatedDots(page))?.border;
	await expect.poll(border).toBe('black');
	const restore = await loseSketchContext(page);
	await expect(hikeLine(page)).toHaveCount(101);
	await restore();
	await expect(hikeLine(page)).toHaveCount(0);
	await expect.poll(border).toBe('black');
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect.poll(border).toBe('white');
	await page.getByRole('button', { name: 'Map Modes' }).press('Enter');
	await page.getByRole('radio', { name: 'Automatic' }).press('ArrowRight');
	await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked();
	await page.keyboard.press('Escape');
	await expect.poll(border).toBe('black');
	const point = await isolatedDots(page);
	if (!point) throw Error('Missing isolated points');
	if (hasTouch) await page.touchscreen.tap(point.x, point.y);
	else await page.mouse.click(point.x, point.y);
	await expect(page.getByRole('heading', { name: dots.title })).toBeVisible();
});
