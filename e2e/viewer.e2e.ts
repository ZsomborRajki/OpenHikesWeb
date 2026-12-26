import { readFile } from 'node:fs/promises';
import { expect, openHike, serveHike, test, TRAIL, WALK } from './support/app.ts';
import { highlight, hikeLine, marker, pin } from './support/map.ts';

test.describe('a shared hike', () => {
	test('says what the walk is, who shared it, and what it adds up to', async ({ page }) => {
		await openHike(page, WALK);

		await expect(page).toHaveTitle('Thumsee Loop · OpenHikes');
		await expect(page.getByText('A walk recorded with OpenHikes · June 12, 2026')).toBeVisible();
		await expect(page.getByText('Shared by Anna')).toBeVisible();
		await expect(page.getByRole('term')).toHaveText([
			'Distance',
			'Ascent',
			'Descent',
			'Highest Point',
			'Lowest Point',
			'Duration',
			'Moving Time',
			'Overall Average Speed',
			'Moving Average Speed',
			'Estimated Max Speed'
		]);
		await expect(page.getByRole('definition')).toHaveText([
			'5.3 km',
			'202 m',
			'202 m',
			'721 m',
			'519 m',
			'2 hrs 10 mins',
			'2 hrs',
			'2.4 km/h',
			'2.6 km/h',
			'3.2 km/h'
		]);
	});

	test('splits the walk at its stop and keeps its clock relative', async ({ page }) => {
		await openHike(page);
		const rows = page
			.getByRole('region', { name: 'Segments' })
			.getByRole('list')
			.getByRole('listitem');
		await expect(rows).toHaveText([
			/Segment 1 · 2.7 km\s*Duration 1 hr\s*Average Speed 2.7 km\/h\s*Ascent 184 m\s*Stopped for 12 mins 30 secs\.?/,
			/Segment 2 · 2.6 km\s*Duration 57 mins 30 secs\.?\s*Average Speed 2.7 km\/h\s*Ascent 12 m/
		]);
	});

	test('leaves a walk in one piece without a segments list', async ({ page }) => {
		const document = JSON.parse(WALK.text) as { line: { breaks: number[] } };
		document.line.breaks = [];
		await openHike(page, { ...WALK, text: JSON.stringify(document) });
		await expect(page.getByRole('region', { name: 'Segments' })).toHaveCount(0);
		await expect(page.getByText('Moving Average Speed')).toBeVisible();
	});

	test('omits speeds, segments and elapsed time when the sender left times out', async ({
		page
	}) => {
		const document = JSON.parse(WALK.text) as {
			line: { seconds: string | null };
			figures: { durationSeconds: number | null; movingSeconds: number | null };
		};
		document.line.seconds = null;
		document.figures.durationSeconds = null;
		document.figures.movingSeconds = null;
		await openHike(page, { ...WALK, text: JSON.stringify(document) });
		await expect(page.getByRole('region', { name: 'Segments' })).toHaveCount(0);
		await expect(page.getByRole('term')).toHaveText([
			'Distance',
			'Ascent',
			'Descent',
			'Highest Point',
			'Lowest Point'
		]);
		const chart = page.getByRole('slider', { name: 'Position along the hike' });
		await chart.press('End');
		await expect(chart).toHaveAttribute(
			'aria-valuetext',
			/^5\.3 kilometres · 528 metres · -?\d+% grade · /
		);
	});

	test('draws the walk in its color, cut where the hiker paused, with a pin on each place', async ({
		page
	}) => {
		await openHike(page, WALK);

		await expect(hikeLine(page)).toHaveCount(1);
		await expect(hikeLine(page)).toHaveAttribute('d', /^M[^M]+M[^M]+$/);
		await expect(hikeLine(page)).toHaveAttribute('style', /stroke: rgb\(27, 127, 59\)/);
		await expect(pin(page, 'Start and finish')).toBeVisible();
		await expect(pin(page, 'Bench')).toBeVisible();
		await expect(pin(page, 'Parking by the Lake')).toBeVisible();
	});

	test('shows the hiker’s notes and places in the panel', async ({ page }) => {
		await openHike(page, WALK);

		await expect(page.getByRole('region', { name: 'Notes' })).toContainText(
			'the bench at the far end is in the sun'
		);
		await expect(page.getByRole('region', { name: 'Places' }).getByRole('listitem')).toHaveText([
			/Bench\s+Viewpoint/,
			/Parking by the Lake\s+Parking · Free before nine\./
		]);
	});

	test('shows a drawn trail with the time it should take', async ({ page }) => {
		await openHike(page, TRAIL);

		await expect(page.getByText('A trail · September 6, 2026')).toBeVisible();
		await expect(page.getByRole('term').last()).toHaveText('Walking Time');
		await expect(page.getByRole('definition').last()).toHaveText('About 2 hrs 23 mins');
		await expect(page.getByText(/^Shared by/)).toHaveCount(0);
		await expect(pin(page, 'Start')).toBeVisible();
		await expect(pin(page, 'Finish')).toBeVisible();
		await expect(pin(page, 'Kühroint')).toBeVisible();
	});

	test('reads out the height under a scrub, and marks the place on the map', async ({ page }) => {
		await openHike(page, WALK);
		const chart = page.getByRole('slider', { name: 'Position along the hike' });
		await expect(highlight(page)).toBeHidden();

		await chart.focus();
		await chart.press('End');

		await expect(chart).toHaveAttribute(
			'aria-valuetext',
			/^5\.3 kilometres · 528 metres · 2 hrs 10 mins elapsed · -?\d+% grade · /
		);
		await expect(highlight(page)).toBeVisible();

		await chart.blur();

		await expect(highlight(page)).toBeHidden();
	});

	test('steps along the hike by the arrow keys, as a slider does', async ({ page }) => {
		await openHike(page, WALK);
		const chart = page.getByRole('slider', { name: 'Position along the hike' });
		await chart.focus();

		await chart.press('ArrowUp');
		await expect(chart).not.toHaveAttribute('aria-valuenow', '0');

		await chart.press('ArrowDown');
		await expect(chart).toHaveAttribute('aria-valuenow', '0');
	});

	test('downloads the hike as a GPX file, with its places and no time of day', async ({ page }) => {
		await openHike(page, WALK);

		const downloading = page.waitForEvent('download');
		await page.getByRole('button', { name: 'Download GPX' }).click();
		const download = await downloading;

		expect(download.suggestedFilename()).toBe('Thumsee Loop.gpx');
		const contents = await readFile(await download.path(), 'utf8');
		expect(contents).toContain('creator="OpenHikes Web"');
		expect(contents.match(/<trkpt /g)).toHaveLength(49);
		expect(contents.match(/<trkseg>/g)).toHaveLength(2);
		expect(contents.match(/<wpt /g)).toHaveLength(2);
		expect(contents).not.toContain('<time>');
	});

	test('sends someone who wants the app to the App Store', async ({ page }) => {
		await openHike(page, WALK);

		await expect(page.getByRole('link', { name: 'Get OpenHikes' })).toHaveAttribute(
			'href',
			'https://apps.apple.com/app/id6787467479'
		);
	});
});

test.describe('a link that shows no hike', () => {
	test('says the hike is gone when the Worker has none', async ({ page }) => {
		await serveHike(page, WALK.id, 404, '{"problem":"notFound"}');
		await page.goto(`/${WALK.id}`);

		await expect(page.getByRole('heading', { name: 'Hike Not Found' })).toBeVisible();
		await expect(page.getByText(/may have stopped sharing it/)).toBeVisible();
		await expect(hikeLine(page)).toHaveCount(0);
	});

	test('says the hike is gone once its link is stopped, on the way back from its editor or to it', async ({
		page
	}) => {
		await openHike(page, WALK);
		await page.getByRole('link', { name: 'Edit Route' }).click();
		await expect(page.getByRole('heading', { name: 'Edit Route', level: 1 })).toBeVisible();

		await serveHike(page, WALK.id, 404, '{"problem":"notFound"}');
		await page.getByRole('link', { name: 'Thumsee Loop' }).click();

		await expect(page.getByRole('heading', { name: 'Hike Not Found', level: 1 })).toBeVisible();
		await serveHike(page, WALK.id, 200, WALK.text);
		await page.reload();
		await expect(page.getByRole('heading', { name: 'Thumsee Loop', level: 1 })).toBeVisible();
		await serveHike(page, WALK.id, 404, '{"problem":"notFound"}');
		await page.getByRole('link', { name: 'Edit Route' }).click();
		await expect(page.getByRole('heading', { name: 'Hike Not Found', level: 1 })).toBeVisible();
		await expect(marker(page, 'End handle on the map')).toHaveCount(0);
	});

	test('says the hike cannot be read when its document is not one', async ({ page }) => {
		await serveHike(page, WALK.id, 502, '{"problem":"unreadable"}');
		await page.goto(`/${WALK.id}`);

		await expect(page.getByRole('heading', { name: 'Hike Can’t Be Shown' })).toBeVisible();
	});

	test('offers to try again when the hike could not be had, and shows it then', async ({
		page
	}) => {
		await serveHike(page, WALK.id, 503, '{"problem":"unavailable"}');
		await page.goto(`/${WALK.id}`);
		await expect(page.getByRole('heading', { name: 'Hike Not Loaded' })).toBeVisible();

		await page.unroute(`**/api/hikes/${WALK.id}`);
		await serveHike(page, WALK.id, 200, WALK.text);
		await page.getByRole('button', { name: 'Try Again' }).click();

		await expect(page.getByRole('heading', { name: 'Thumsee Loop', level: 1 })).toBeVisible();
	});

	test('says the hike is on its way while it is', async ({ page }) => {
		const answer = Promise.withResolvers<undefined>();
		await page.route(`**/api/hikes/${WALK.id}`, async (route) => {
			await answer.promise;
			await route.fulfill({ status: 200, contentType: 'application/json', body: WALK.text });
		});
		await page.goto(`/${WALK.id}`);

		await expect(page.getByRole('heading', { name: 'Opening Hike' })).toBeVisible();
		await expect(page.getByRole('status')).toContainText('Getting the Hike');

		answer.resolve(undefined);

		await expect(page.getByRole('heading', { name: 'Thumsee Loop', level: 1 })).toBeVisible();
	});
});
