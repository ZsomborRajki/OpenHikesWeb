import de from '../src/lib/general/catalogs/de.json' with { type: 'json' };
import { expect, openHike, test, TRAIL, WALK } from './support/app.ts';
import { failTrailSquares, holdTrailSquares } from './support/tiles.ts';
import { barSegments } from './support/trail.ts';

test.describe('what OpenStreetMap says of a hike’s trail', () => {
	test('shows what the walk runs on, share by share', async ({ page }) => {
		await openHike(page, WALK);

		const trail = page.getByRole('region', { name: 'Trail' });
		await expect(trail.getByRole('heading', { name: 'Surface', level: 3 })).toBeVisible();
		await expect(trail.getByRole('img', { name: 'Surface breakdown' })).toHaveAccessibleDescription(
			'17% Gravel, 9% Paved, 7% Ground, 63% Not mapped, and 4% Unknown'
		);
		const rows = trail.getByRole('list', { name: 'Surface' }).getByRole('listitem');
		await expect(rows).toHaveText([
			'Gravel Gravel and compacted hardcore 17% 898 m',
			'Paved Asphalt, concrete, paving stones 9% 498 m',
			'Ground Dirt, grass, sand, mud 7% 365 m',
			'Not mapped No mapped trail nearby 63% 3.3 km',
			'Unknown Mapped trail, untagged surface 4% 210 m'
		]);
		// One name a row, read as the app's VoiceOver reads it.
		await expect(rows.first()).toHaveAccessibleName(
			'Gravel, Gravel and compacted hardcore, 17%, 898 metres'
		);
		await expect(rows.last()).toHaveAccessibleName(
			'Unknown, Mapped trail, untagged surface, 4%, 210 metres'
		);
		await expect(
			trail.getByText('Surfaces from OpenStreetMap, which describes 34% of this route.')
		).toBeVisible();
	});

	test('shows how demanding the walk is, grade by grade', async ({ page }) => {
		await openHike(page, WALK);

		const trail = page.getByRole('region', { name: 'Trail' });
		await expect(
			trail.getByRole('img', { name: 'Difficulty breakdown' })
		).toHaveAccessibleDescription('6% Mountain Hiking, 1% Hiking, 63% Not mapped, and 31% Unknown');
		const rows = trail.getByRole('list', { name: 'Difficulty' }).getByRole('listitem');
		await expect(rows).toHaveText([
			'Mountain Hiking Steeper path, surefootedness helpful 6% 323 m',
			'Hiking Marked path, gentle terrain 1% 39 m',
			'Not mapped No mapped trail nearby 63% 3.3 km',
			'Unknown Mapped trail, untagged difficulty 31% 1.6 km'
		]);
		await expect(rows.first()).toHaveAccessibleName(
			'Mountain Hiking, Steeper path, surefootedness helpful, 6%, 323 metres'
		);
		await expect(
			trail.getByText(
				'Difficulty grades from OpenStreetMap (SAC scale), which describes 7% of this route.'
			)
		).toBeVisible();
	});

	test('draws each share as much of its bar as it is of the hike, flush to the end', async ({
		page
	}) => {
		await openHike(page, WALK);
		await expect(page.getByRole('region', { name: 'Trail' })).toBeVisible();

		const segments = await barSegments(page, 'Difficulty breakdown');

		expect(segments.map(({ share }) => Math.round(share * 1000) / 1000)).toEqual([
			0.061, 0.007, 0.625, 0.306
		]);
		expect(segments.reduce((sum, { share }) => sum + share, 0)).toBeCloseTo(1, 6);
		// Mountain hiking in the line's yellow, hiking in its green: the shares read as the line does.
		expect(segments.slice(0, 2).map(({ color }) => color)).toEqual([
			'rgb(255, 204, 0)',
			'rgb(52, 199, 89)'
		]);
	});

	test('shows the trail’s shares too', async ({ page }) => {
		await openHike(page, TRAIL);

		const trail = page.getByRole('region', { name: 'Trail' });
		await expect(trail.getByRole('img', { name: 'Surface breakdown' })).toHaveAccessibleDescription(
			'21% Gravel, 1% Ground, and 77% Not mapped'
		);
		await expect(
			trail.getByRole('img', { name: 'Difficulty breakdown' })
		).toHaveAccessibleDescription('6% Mountain Hiking, 5% Hiking, 77% Not mapped, and 11% Unknown');
	});

	test('shows the card once the trail is measured, and nothing before', async ({ page }) => {
		const release = await holdTrailSquares(page);
		await openHike(page, WALK);

		await expect(page.getByRole('radio', { name: 'Elevation' })).toBeChecked();
		await expect(page.getByRole('region', { name: 'Trail' })).toHaveCount(0);
		const chart = page.getByRole('slider', { name: 'Position along the hike' });
		await chart.press('Home');
		await expect(chart).toHaveAttribute('aria-valuetext', /6% grade · Reading surface…$/);
		release();
		await expect(chart).toHaveAttribute('aria-valuetext', /6% grade · Ground$/);

		await expect(page.getByRole('region', { name: 'Trail' })).toBeVisible();
	});

	test('shows no card when the trail under the hike cannot be read', async ({ page }) => {
		await failTrailSquares(page);
		await openHike(page, WALK);

		await page.getByRole('radio', { name: 'Difficulty' }).click();

		const chart = page.getByRole('slider', { name: 'Position along the hike' });
		await chart.press('Home');
		await expect(chart).toHaveAttribute('aria-valuetext', /6% grade · Surface unavailable$/);

		// The caption says the answer is in, and that there is nothing to show of it.
		await expect(page.getByRole('status', { name: 'Color By' })).toContainText(
			'No OpenStreetMap difficulty grades were found along this hike.'
		);
		await expect(page.getByRole('region', { name: 'Trail' })).toHaveCount(0);
	});

	test.describe('in a German browser', () => {
		test.use({ locale: 'de-DE' });

		test('reads shares with German names, percentages and conjunctions', async ({ page }) => {
			await openHike(page, WALK);
			const trail = page.getByRole('region', { name: de.trail, exact: true });
			await expect(
				trail.getByRole('img', { name: de.difficultyBreakdown })
			).toHaveAccessibleDescription(
				`6 % ${de.mountainHiking}, 1 % ${de.hiking}, 63 % ${de.unmapped} und 31 % ${de.unknown}`
			);
		});
	});
});
