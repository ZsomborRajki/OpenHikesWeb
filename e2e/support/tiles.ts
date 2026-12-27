//
// The tile server, as the suites answer it. The one place they know its
// address and the shape of its answers.
//
// The page asks it for the squares of the trail graph under every hike it
// shows, and for those of the trail graph and the heights under a trail
// being drawn, and the network is shut, so every suite answers it: with a
// manifest naming one routing archive and one elevation archive, the golden
// squares where it has them, and ground with nothing on it everywhere else,
// as the server answers a square it does not hold.
//

import { packedFile, step, strings, varint } from '../../src/lib/tiles/packed-bytes.fixtures.ts';
import type { BrowserContext, Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const TILE_SERVER = 'https://tiles.openhikes.app';
/**
 * The archives the golden squares were cut from, and where they are kept:
 * `src/lib/routing/fixtures/README.md`, `src/lib/elevation/fixtures/README.md`.
 */
const ROUTING_ARCHIVE = 'routing-20261201-11';
const ELEVATION_ARCHIVE = 'elevation-20261126-20';
const PLACES_ARCHIVE = 'places-20261225';
const ROUTES_ARCHIVE = 'routes-20261225';
const WALKS_ARCHIVE = 'trails-20261225-20';
export const DAY_HIKES = `${TILE_SERVER}/${WALKS_ARCHIVE}/**/*.bin`;
const GOLDEN_FOLDERS: Readonly<Record<string, string>> = {
	[ROUTING_ARCHIVE]: 'routing',
	[PLACES_ARCHIVE]: 'places',
	[WALKS_ARCHIVE]: 'trails',
	[ELEVATION_ARCHIVE]: 'elevation'
};
const MANIFEST = {
	version: 1,
	revision: 1,
	routes: [{ name: ROUTES_ARCHIVE, generation: 1, zoom: 11 }],
	places: [{ name: PLACES_ARCHIVE, generation: 1, zoom: 9 }],
	trails: [{ name: WALKS_ARCHIVE, generation: 1, zoom: 11 }],
	routing: [{ name: ROUTING_ARCHIVE, generation: 1, zoom: 12 }],
	elevation: [{ name: ELEVATION_ARCHIVE, generation: 1, zoom: 12 }]
};
/** What the server sends with everything, so the page may read it. */
const CROSS_ORIGIN = { 'access-control-allow-origin': '*' };
/** Every square of the trail graph. */
const TRAIL_SQUARES = `${TILE_SERVER}/${ROUTING_ARCHIVE}/**/*.bin`;
const SQUARE_PATH = /^\/([a-z0-9-]+)\/(\d+)\/(\d+)\/(\d+)\.bin$/;
const NO_CONTENT = 204;

/** The golden square filed at `pathname` on the server, or `null` where there is none. */
function goldenSquare(pathname: string): Buffer | null {
	const [archive, ...tile] = SQUARE_PATH.exec(pathname)?.slice(1) ?? [];
	const folder = archive === undefined ? undefined : GOLDEN_FOLDERS[archive];
	if (folder === undefined) return null;
	if (folder === 'trails') tile.shift();
	const file = path.join(
		import.meta.dirname,
		`../../src/lib/${folder}/fixtures/${tile.join('-')}.bin`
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

/** Answers every square of the trail graph the page asks for with the server failing, as a 500. */
export async function failTrailSquares(page: Page): Promise<void> {
	await page.route(TRAIL_SQUARES, (route) =>
		route.fulfill({ status: 500, headers: CROSS_ORIGIN, body: 'Internal Server Error' })
	);
}

/** Answers the trail graph's squares as the server does again, after `failTrailSquares`. */
export async function mendTrailSquares(page: Page): Promise<void> {
	await page.unroute(TRAIL_SQUARES);
}

/**
 * Holds every square of the trail graph the page asks for until the
 * function it gives is called, and then answers each as the server would.
 */
export async function holdTrailSquares(page: Page): Promise<() => void> {
	const released = Promise.withResolvers<undefined>();
	await page.route(TRAIL_SQUARES, async (route) => {
		await released.promise;
		await route.fallback();
	});
	return () => {
		released.resolve(undefined);
	};
}

export function dayHikeRequests(page: Page): () => number {
	let asks = 0;
	page.on('request', (request) => {
		if (request.url().startsWith(`${TILE_SERVER}/${WALKS_ARCHIVE}/`)) asks++;
	});
	return () => asks;
}

export async function answerDayHikes(
	page: Page,
	answer: 'wait' | 'fail' | 'partial' | 'empty'
): Promise<() => void> {
	const released = Promise.withResolvers<undefined>();
	await page.route(DAY_HIKES, async (route) => {
		if (answer === 'wait') await released.promise;
		if (answer === 'wait' || (answer === 'partial' && route.request().url().endsWith('/557.bin')))
			return route.fallback();
		return route.fulfill({ status: answer === 'empty' ? NO_CONTENT : 500, headers: CROSS_ORIGIN });
	});
	return () => {
		released.resolve(undefined);
	};
}

export async function elevationResponse(page: Page, fail: boolean): Promise<() => void> {
	const released = Promise.withResolvers<undefined>();
	await page.route(`${TILE_SERVER}/${ELEVATION_ARCHIVE}/**/*.bin`, async (route) => {
		await released.promise;
		return fail ? route.fulfill({ status: 500, headers: CROSS_ORIGIN }) : route.fallback();
	});
	return () => released.resolve(undefined);
}

// A press at the middle of the filtered search hits two routes. Only
// Mühlenweg is in the day-hike archive served by the regular fixture.
export async function overlappingRoutes(page: Page) {
	const body = packedFile(
		'OHRS',
		1,
		Uint8Array.from([
			100,
			...strings(['name', 'network', 'Mühlenweg', 'lwn', 'Long Way', 'iwn']),
			2,
			...step(29768),
			2,
			0,
			2,
			1,
			3,
			...step(12345678),
			2,
			0,
			4,
			1,
			5,
			1,
			4,
			2,
			0,
			1,
			2,
			...step(4935),
			...step(826),
			0,
			...step(2)
		])
	);
	await page.route(TILE_SERVER + '/' + ROUTES_ARCHIVE + '/11/753/557.bin', (route) =>
		route.fulfill({ headers: CROSS_ORIGIN, body: Buffer.from(body) })
	);
}

// A spring on the Thumsee walk with enumerated facts and a mapper's note.
export async function springWithFacts(page: Page) {
	const tags = [
		'natural',
		'spring',
		'fee',
		'no',
		'access',
		'customers',
		'drinking_water',
		'yes',
		'description',
		'Only in summer'
	];
	const body = packedFile(
		'OHPS',
		2,
		Uint8Array.from([
			...varint(10000),
			...strings(tags),
			1,
			0,
			...step(1),
			...step(477165),
			...step(128411),
			0,
			0,
			tags.length / 2,
			...tags.keys()
		])
	);
	await page.route(TILE_SERVER + '/' + PLACES_ARCHIVE + '/9/192/137.bin', (route) =>
		route.fulfill({ headers: CROSS_ORIGIN, body: Buffer.from(body) })
	);
}
