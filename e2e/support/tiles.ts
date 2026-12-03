//
// The tile server, as the suites answer it. The one place they know its
// address and the shape of its answers.
//
// The page asks it for the squares of the trail graph under every hike it
// shows, and the network is shut, so every suite answers it: with a manifest
// naming one routing archive, the golden squares where it has them, and
// ground with nothing on it everywhere else, as the server answers a square
// it does not hold.
//

import type { BrowserContext, Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const TILE_SERVER = 'https://tiles.openhikes.app';
/** The archive the golden squares were cut from: `src/lib/routing/fixtures/README.md`. */
const ROUTING_ARCHIVE = 'routing-20261201-11';
const MANIFEST = {
	version: 1,
	revision: 1,
	routing: [{ name: ROUTING_ARCHIVE, generation: 1, zoom: 12 }]
};
/** What the server sends with everything, so the page may read it. */
const CROSS_ORIGIN = { 'access-control-allow-origin': '*' };
/** Every square of every archive. */
const SQUARES = `${TILE_SERVER}/**/*.bin`;
const SQUARE_PATH = new RegExp(`^/${ROUTING_ARCHIVE}/(\\d+)/(\\d+)/(\\d+)\\.bin$`);
const NO_CONTENT = 204;

/** The golden square filed at `pathname` on the server, or `null` where there is none. */
function goldenSquare(pathname: string): Buffer | null {
	const tile = SQUARE_PATH.exec(pathname)?.slice(1);
	if (tile === undefined) return null;
	const file = path.join(
		import.meta.dirname,
		`../../src/lib/routing/fixtures/${tile.join('-')}.bin`
	);
	return existsSync(file) ? readFileSync(file) : null;
}

/** Answers the tile server for every page of `context`, as it answers for the golden hikes. */
export async function serveTileServer(context: BrowserContext): Promise<void> {
	await context.route(`${TILE_SERVER}/**`, (route) => {
		const { pathname } = new URL(route.request().url());
		if (pathname === '/manifest.json')
			return route.fulfill({ headers: CROSS_ORIGIN, json: MANIFEST });
		const square = goldenSquare(pathname);
		if (square === null) return route.fulfill({ status: NO_CONTENT, headers: CROSS_ORIGIN });
		return route.fulfill({
			headers: CROSS_ORIGIN,
			contentType: 'application/octet-stream',
			body: square
		});
	});
}

/** Answers every square the page asks for with the server failing, as a 500. */
export async function failTrailSquares(page: Page): Promise<void> {
	await page.route(SQUARES, (route) =>
		route.fulfill({ status: 500, headers: CROSS_ORIGIN, body: 'Internal Server Error' })
	);
}

/**
 * Holds every square the page asks for until the function it gives is
 * called, and then answers each as the server would.
 */
export async function holdTrailSquares(page: Page): Promise<() => void> {
	const released = Promise.withResolvers<undefined>();
	await page.route(SQUARES, async (route) => {
		await released.promise;
		await route.fallback();
	});
	return () => {
		released.resolve(undefined);
	};
}
