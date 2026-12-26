import type { Page } from '@playwright/test';
import { snapshot } from '#lib/hikes/weather.fixtures.ts';

// Only the map is live. The static preview has no weather Worker.
export async function stubServices({ page }: { page: Page }): Promise<void> {
	// Even the real map suite must never automate the public tile service.
	await page.context().route('https://tile.openstreetmap.org/**', (route) => route.abort());
	await page.route('**/api/photos', (r) => r.fulfill({ json: { photos: [] } }));
	await page.route('**/api/places/*', (r) => r.fulfill({ json: { article: null, photo: null } }));
	await page.route('**/api/search/square', (route) => route.fulfill({ json: [] }));
	await page.route('**/api/weather', (route) => route.fulfill({ json: snapshot() }));
}
