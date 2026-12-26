import type { Page } from '@playwright/test';
import { photo } from '../../src/lib/places/photos/media.fixtures.ts';
export async function servePhotos(page: Page) {
	await page.route('**/api/photos', (r) =>
		r.fulfill({ json: { photos: [photo(2, 8.245429, 49.34635), photo(), photo(3, 8.31, 49.3)] } })
	);
	await page.route('**/api/photos/*/*', (r) =>
		r.fulfill({ path: 'static/about/images/icon-512.jpg', contentType: 'image/jpeg' })
	);
}
