import { walk } from '#lib/library/library.fixtures.ts';
import { savedHikes } from './support/saved-hikes.ts';
import { violations } from './support/accessibility.ts';
import { expect, test } from './support/app.ts';

test('one hike fills its own month, and the chart, table and records work by keyboard and pointer', async ({
	page
}) => {
	await page.clock.setFixedTime(new Date('2026-09-10T00:00:00Z'));
	await savedHikes(page, [walk()]);
	const totals = page.getByRole('link', { name: 'Totals' });
	await totals.click();
	const chart = page.getByRole('slider', { name: 'Monthly distance' });
	await expect(chart).toHaveAttribute('aria-valuetext', /June 2026/);
	await chart.press('Home');
	await expect(chart).toHaveAttribute('aria-valuetext', /January 2026 · 0 km/);
	await chart.press('ArrowRight');
	await expect(chart).toHaveAttribute('aria-valuetext', /February/);
	await chart.press('End');
	await expect(chart).toHaveAttribute('aria-valuetext', /December/);
	await chart.click({ position: { x: 4, y: 12 } });
	await expect(chart).toHaveAttribute('aria-valuetext', /January/);
	await page.getByText('Monthly distances', { exact: true }).click();
	await expect(page.getByRole('row')).toHaveCount(13);
	expect(await violations(page)).toEqual([]);
	const record = page.getByRole('link', { name: /Longest/ });
	await record.click();
	await expect(page.getByRole('heading', { name: walk().title })).toBeVisible();
	await totals.click();
	await expect(record).toBeFocused();
	await page.getByRole('link', { name: 'My Hikes' }).click();
	await expect(totals).toBeFocused();
});

test('history and totals count the same walks, hiding untimed links and future starts', async ({
	page
}) => {
	await page.clock.setFixedTime(new Date('2026-09-10T00:00:00Z'));
	await savedHikes(page, [
		walk(),
		{ ...walk('a'), title: 'Old route', startsAt: Date.UTC(2025, 9, 10) },
		{ ...walk('b'), title: 'Shared', startsAt: null },
		{ ...walk('c'), title: 'Later', startsAt: Date.UTC(2026, 10, 10) }
	]);
	const history = page.getByRole('link', { name: 'History' });
	await history.click();
	await expect(page.getByRole('listitem')).toHaveCount(2);
	await expect(page.getByRole('heading', { level: 2 })).toHaveText(['June 2026', 'October 2025']);
	expect(await violations(page)).toEqual([]);
	const older = page.getByRole('link', { name: /Old route/ });
	await older.click();
	await expect(page.getByRole('heading', { name: 'Old route' })).toBeVisible();
	await page.goBack();
	await expect(older).toBeFocused();
	await page.getByRole('link', { name: 'My Hikes' }).click();
	await expect(history).toBeFocused();
	await page.getByRole('link', { name: 'Totals' }).click();
	await expect(page.getByText(/0 km by this time in 2025/)).toBeVisible();
	await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', /June 2026.*June 2025/);
});

test('a clockless library explains how to start', async ({ page }) => {
	await savedHikes(page, [{ ...walk(), startsAt: null }]);
	for (const name of ['Totals', 'History']) {
		await page.getByRole('link', { name }).click();
		await expect(page.getByRole('heading', { name: 'No Walks Yet' })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Import a GPX File' })).toBeVisible();
		await page.getByRole('link', { name: 'My Hikes' }).click();
	}
});

test('history follows edits, reverts, deletion and undo in another tab', async ({
	page,
	context
}) => {
	await page.clock.setFixedTime(new Date('2026-09-10T00:00:00Z'));
	await savedHikes(page, [{ ...walk(), recorded: false }]);
	await page.getByRole('link', { name: 'History' }).click();
	const row = page.getByRole('link', { name: /Thumsee/ });
	await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
	await expect(row).toHaveAttribute('href', /from=history/);
	const href = await row.getAttribute('href');
	if (!href) throw new Error('Missing local address');
	const other = await context.newPage();
	await other.goto(href);
	const button = (name: string) => other.getByRole('button', { name, exact: true });
	await button('Edit Route').click();
	await button('Whole Route').click();
	await other.getByRole('menuitem', { name: 'Reverse' }).click();
	await button('Save Route').click();
	const empty = page.getByRole('heading', { name: 'No Walks Yet' });
	await expect(empty).toBeVisible();
	await button('Revert to Original').click();
	await button('Revert').click();
	await expect(row).toBeVisible();
	await button('Delete').click();
	await expect(empty).toBeVisible();
	await button('Undo Delete').click();
	await expect(row).toHaveAttribute('href', href);
});

test('a failed read cannot look like an empty year', async ({ page }) => {
	await savedHikes(page, [{ ...walk(), route: [] }]);
	await page.getByRole('link', { name: 'Totals' }).click();
	await expect(page.getByRole('alert')).toContainText('couldn’t read the library');
	await expect(page.getByRole('heading', { name: 'No Walks Yet' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Try Again' })).toBeVisible();
});

test('the chart and monthly table fit a narrow phone', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 680 });
	await page.clock.setFixedTime(new Date('2026-09-10T00:00:00Z'));
	await savedHikes(page, [walk(), { ...walk('two'), startsAt: Date.UTC(2025, 5, 10) }]);
	await page.getByRole('link', { name: 'Totals' }).click();
	await page.getByText('Monthly distances', { exact: true }).click();
	for (const role of ['slider', 'table'] as const) {
		const box = await page.getByRole(role).boundingBox();
		if (!box) throw new Error('Missing chart or table');
		expect(box.width).toBeGreaterThan(220);
		expect(box.x + box.width).toBeLessThanOrEqual(320);
	}
});

test('history adds a future start as it happens without another storage change', async ({
	page
}) => {
	const instant = Date.UTC(2026, 4, 10, 10);
	await page.clock.install({ time: instant });
	await savedHikes(page, [{ ...walk(), startsAt: instant + 60000 }]);
	await page.getByRole('link', { name: 'History' }).click();
	await expect(page.getByRole('heading', { name: 'No Walks Yet' })).toBeVisible();
	await page.clock.fastForward(61000);
	await expect(page.getByRole('link', { name: /Thumsee/ })).toBeVisible();
});

for (const view of ['History', 'Totals']) {
	test('deleting from ' + view + ' offers Undo in My Hikes', async ({ page }) => {
		await page.clock.setFixedTime(new Date('2026-09-10T00:00:00Z'));
		await savedHikes(page, [walk()]);
		await page.getByRole('link', { name: view }).click();
		await page.getByRole('link', { name: view === 'History' ? /Thumsee/ : /Longest/ }).click();
		await page.getByRole('button', { name: 'Delete', exact: true }).click();
		await expect(page).toHaveURL('/hikes');
		const undo = page.getByRole('button', { name: 'Undo Delete' });
		await expect(undo).toBeFocused();
		await undo.press('Enter');
		await expect(page.getByRole('link', { name: /Thumsee/ })).toBeVisible();
	});
}
