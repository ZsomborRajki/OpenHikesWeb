import { expect, openHike, test } from './support/app.ts';
import { hikeWidth, mapSurface, pin, stop } from './support/map.ts';

for (const input of ['keyboard', 'pointer'] as const) {
	test(`zooms, finds one position and fits the hike by ${input}`, async ({
		page,
		context,
		hasTouch
	}) => {
		await context.grantPermissions(['geolocation']);
		await context.setGeolocation({ latitude: 47, longitude: 10, accuracy: 75 });
		await openHike(page);
		const button = (name: string) => page.getByRole('button', { name, exact: true });
		const press = async (name: string) => {
			const target = button(name);
			if (input === 'keyboard') await target.press('Enter');
			else if (hasTouch) await target.tap();
			else await target.click();
		};

		const scale = page.getByRole('img', { name: /^Map scale,/ });
		const dot = page.getByRole('img', { name: 'My Location, accurate to 75 m' });
		const start = pin(page, 'Start and finish');
		await expect(start).toBeInViewport();
		const original = await hikeWidth(page);
		const label = await scale.innerText();
		expect(original).toBeGreaterThan(0);
		await press('Zoom in');
		await expect.poll(() => hikeWidth(page)).toBeCloseTo(original * 2, 0);
		await expect(scale).not.toHaveText(label);
		await press('Zoom out');
		await expect.poll(() => hikeWidth(page)).toBeCloseTo(original, 0);
		await expect(scale).toHaveText(label);
		await expect(dot).toHaveCount(0);
		await press('My Location');
		await expect(dot).toBeInViewport();
		await expect(start).not.toBeInViewport();
		await context.setGeolocation({ latitude: 41, longitude: 9, accuracy: 20 });
		await press('Zoom in');
		await expect(dot).toBeInViewport();
		await press('Fit to Trail');
		await expect(start).toBeInViewport();
		await expect(dot).not.toBeInViewport();
		await expect(scale).toHaveText(label);
		await expect(page).toHaveURL(/thumseeWalkFixture0001$/);
	});
}

test('explains a refusal, returns focus on dismissal and lets the reader retry', async ({
	page,
	context
}) => {
	await openHike(page);
	const locate = page.getByRole('button', { name: 'My Location' });
	await locate.press('Space');
	await expect(page.getByRole('alert')).toContainText(
		'Allow location access in your browser’s site settings'
	);
	await expect(pin(page, 'Start and finish')).toBeInViewport();
	await page.getByRole('button', { name: 'Dismiss' }).press('Enter');
	await expect(locate).toBeFocused();
	await context.setGeolocation({ latitude: 48, longitude: 11, accuracy: 15 });
	await context.grantPermissions(['geolocation']);
	await locate.press('Enter');
	await expect(page.getByRole('img', { name: 'My Location, accurate to 15 m' })).toBeInViewport();
});

test('fits a newly drawn stop and never puts a stop down through a button', async ({ page }) => {
	await page.goto('/make');
	const fit = page.getByRole('button', { name: 'Fit to Trail' });
	await expect(fit).toBeDisabled();
	await page.getByRole('button', { name: 'Zoom in' }).click();
	await expect(fit).toBeDisabled();
	await mapSurface(page).press('Enter');
	await expect(fit).toBeEnabled();
	const scale = page.getByRole('img', { name: /^Map scale,/ });
	await expect(scale).toContainText('km');
	await fit.click();
	await expect(scale).toHaveText(/^\d+ m\s*$/);
	await expect(stop(page, 'Stop 1, Start')).toBeInViewport();
	await expect(stop(page, 'Stop 2')).toHaveCount(0);
});

test('only asks on a press and ignores repeated presses while a fix is pending', async ({
	page
}) => {
	await page.addInitScript(() => {
		let requests = 0;
		Object.defineProperty(navigator, 'geolocation', {
			value: {
				getCurrentPosition: () => {
					document.documentElement.dataset.requests = String(++requests);
				}
			}
		});
	});
	await openHike(page);
	const requests = () => page.evaluate(() => document.documentElement.dataset.requests);
	const locate = page.getByRole('button', { name: 'My Location' });
	await expect(locate).toBeEnabled();
	expect(await requests()).toBeUndefined();
	await locate.press('Enter');
	await expect(page.getByText('Finding your location…')).toBeVisible();
	await expect(locate).toBeFocused();
	await page.keyboard.press('Space');
	expect(await requests()).toBe('1');
});
