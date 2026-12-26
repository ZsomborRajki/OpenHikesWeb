import { expect, test as base, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { serveTileServer } from './tiles.ts';

/**
 * `test`, with the network shut. A request that leaves the machine is
 * dropped, and fails the test that made it: the suites run on the sketch
 * map, and nothing in them has a reason to reach a service. The tile server,
 * which the page asks for the trails under every hike, is answered by the
 * suite (`tiles.ts`).
 */
export const test = base.extend<{ shutNetwork: undefined }>({
	shutNetwork: [
		async ({ context }, use) => {
			const strays: string[] = [];
			await context.route(
				// WebKit routes page-created object URLs through this hook too.
				(url) =>
					url.hostname !== 'localhost' &&
					!(url.protocol === 'blob:' && /^http:\/\/localhost:\d+$/.test(url.origin)),
				(route) => {
					strays.push(route.request().url());
					return route.abort();
				}
			);
			// Routed after, so it is asked first.
			await serveTileServer(context);
			await context.route('**/api/photos', (r) => r.fulfill({ json: { photos: [] } }));
			await context.route('**/api/places/*', (r) =>
				r.fulfill({ json: { article: null, photo: null } })
			);
			await context.route('**/api/search/square', (route) => route.fulfill({ json: [] }));
			await context.route('**/api/weather', (route) =>
				route.fulfill({ status: 503, json: { problem: 'unavailable' } })
			);
			await use(undefined);
			expect(strays, 'A suite never reaches the network.').toEqual([]);
		},
		{ auto: true }
	]
});

export { expect };

/** A golden document, and the link the suites open it at. */
export interface SharedFixture {
	readonly id: string;
	readonly title: string;
	readonly text: string;
}

function golden(name: string): string {
	return readFileSync(
		path.join(import.meta.dirname, `../../src/lib/hikes/fixtures/${name}.share.json`),
		'utf8'
	);
}

/** The Thumsee Loop: a recorded walk, with a pause, notes and two places. */
export const WALK: SharedFixture = {
	id: 'thumseeWalkFixture0001',
	title: 'Thumsee Loop',
	text: golden('thumsee-walk')
};

/**
 * The Thumsee Loop with its heights left out, as a hike from a GPX file
 * without them is shared: it has no elevation, and no steepness to color.
 */
export const WALK_WITHOUT_HEIGHTS: SharedFixture = {
	...WALK,
	text: JSON.stringify(withoutHeights(JSON.parse(WALK.text) as Record<string, unknown>))
};

function withoutHeights(document: Record<string, unknown>): Record<string, unknown> {
	return { ...document, line: { ...(document.line as object), elevations: null } };
}

/** A trail drawn up to the Kühroint hut: no times, one place. */
export const TRAIL: SharedFixture = {
	id: 'drawnTrailFixture00001',
	title: 'Up to the Kühroint Hut',
	text: golden('drawn-trail')
};

/**
 * Answers the page's request for link `id` as the site's Worker would, with
 * `status` and `body`. Until a suite says so, the page's request finds
 * nothing to answer it.
 */
export async function serveHike(
	page: Page,
	id: string,
	status: number,
	body: string
): Promise<void> {
	await page.route(`**/api/hikes/${id}`, (route) =>
		route.fulfill({ status, contentType: 'application/json', body })
	);
}

/** Opens `hike` at its link, as a recipient would, and waits for its title. */
export async function openHike(page: Page, hike: SharedFixture = WALK): Promise<void> {
	await serveHike(page, hike.id, 200, hike.text);
	await page.goto(`/${hike.id}`);
	await expect(page.getByRole('heading', { name: hike.title, level: 1 })).toBeVisible();
}
