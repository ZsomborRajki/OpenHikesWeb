import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { InMemorySquareSource, squareKey } from '#lib/tiles/adapters/in-memory-square-source.ts';
import { envelope, packedFile, step, strings } from '#lib/tiles/packed-bytes.fixtures.ts';
import { CELLS, goldenCellFile } from './trail-cell.fixtures.ts';
import { trailCells } from './trail-cell-grid.ts';
import { trailSearch } from './trail-search.ts';
import { ALL_TRAILS, trailPage } from './trail-filters.ts';
import { readTrails, type Answer } from './trail-cell-library.ts';

const search = {
	center: { latitude: 49.35, longitude: 8.27 },
	boxes: [{ south: 49, west: 8.25, north: 49.5, east: 8.5 }]
};
const golden = Object.fromEntries(
	CELLS.map((tile) => [squareKey('trails', tile), readFileSync(goldenCellFile(tile))])
);

// One east-west way with two vertices on the equator, in hundredths of a degree.
function crossing(start: number, end: number, name = 'Trail') {
	const body = [
		100,
		...strings(['name', name, '']),
		1,
		...step(1),
		1,
		0,
		1,
		1,
		2,
		2,
		0,
		...step(start),
		0,
		...step(end - start)
	];
	return packedFile('OHTC', 1, Uint8Array.from(body));
}

function alongEquator(file: Uint8Array, longitude = 0) {
	const boxes = [{ south: 0, west: longitude, north: 0, east: longitude }];
	const copies = Object.fromEntries(
		trailCells(boxes).map((tile) => [squareKey('trails', tile), file])
	);
	return readTrails(
		{ center: { latitude: 0, longitude }, boxes },
		new InMemorySquareSource(copies),
		inflateRaw
	);
}

function page(answer: Answer, limit = 1) {
	return answer.status === 'unavailable'
		? answer
		: { ...answer, ...trailPage(answer.trails, search.center, ALL_TRAILS, limit) };
}

describe('day hikes from the squares', () => {
	it('can yield during decoding and assembly without changing the result', async () => {
		const source = new InMemorySquareSource(golden);
		const pause = vi.fn(() => Promise.resolve());
		const answer = await readTrails(search, source, inflateRaw, undefined, { pause });
		expect(page(answer)).toMatchObject({ status: 'whole', trails: [{ relationId: 3223968 }] });
		expect(pause.mock.calls.length).toBeGreaterThan(1);
	});
	it('opens a hit in the hinted cell without asking about its neighbors', async () => {
		const source = new InMemorySquareSource(golden);
		const batch = vi.spyOn(source, 'squares');
		const address = { relationId: 29768, coordinate: search.center };
		expect(await readTrails(address, source, inflateRaw)).toMatchObject({
			status: 'whole',
			trails: [{ name: 'Mühlenweg' }]
		});
		expect(batch).not.toHaveBeenCalled();
		expect(await readTrails(address, source, inflateRaw, AbortSignal.abort())).toEqual({
			status: 'unavailable'
		});
		expect(batch).not.toHaveBeenCalled();
	});
	it('finds a particular relation across a cell edge even if other trails are nearer', async () => {
		const source = new InMemorySquareSource({ ...golden, 'trails/11/751/557': 'unavailable' });
		const address = { relationId: 29768, coordinate: { latitude: 49.35, longitude: 8.2499 } };
		expect(await readTrails(address, source, inflateRaw)).toMatchObject({
			status: 'partial',
			trails: [{ name: 'Mühlenweg' }]
		});
		expect(await readTrails({ ...address, relationId: 9999999 }, source, inflateRaw)).toMatchObject(
			{ status: 'partial', trails: [] }
		);
	});
	it('offers the nearest three by box center with their lines and facts', async () => {
		const answer = await readTrails(search, new InMemorySquareSource(golden), inflateRaw);
		expect(page(answer, 3)).toMatchObject({
			status: 'whole',
			trails: [
				{ relationId: 3223968 },
				{ relationId: 3223967 },
				{
					relationId: 29768,
					name: 'Mühlenweg',
					facts: {
						network: 'lwn',
						maintainer: 'Gemeinde Haßloch',
						origin: 'Haßloch, Vogelpark',
						waymark: { color: 'black' }
					}
				}
			]
		});
	});

	it('counts an absent square as known empty ground', async () => {
		expect(await readTrails(search, new InMemorySquareSource(), inflateRaw)).toEqual({
			status: 'whole',
			trails: []
		});
	});

	it('keeps the readable squares when one is unavailable and another corrupt', async () => {
		const source = new InMemorySquareSource({
			...golden,
			'trails/11/753/556': 'unavailable',
			'trails/11/754/557': Uint8Array.of(0)
		});
		expect(page(await readTrails(search, source, inflateRaw))).toMatchObject({
			status: 'partial',
			trails: [{ relationId: 3223968 }]
		});
	});

	it('keeps already answered squares when a held request reaches its deadline', async () => {
		const source = new InMemorySquareSource(golden);
		const square = source.square.bind(source);
		const held = Promise.withResolvers<undefined>();
		vi.spyOn(source, 'square').mockImplementation((set, tile, signal) => {
			if (tile.x !== 753 || tile.y !== 556) return square(set, tile, signal);
			return new Promise((resolve) => {
				signal?.addEventListener('abort', () => {
					resolve({ status: 'unavailable' });
				});
				held.resolve(undefined);
			});
		});
		const deadline = new AbortController();
		const reader = new AbortController();
		const answer = readTrails(search, source, inflateRaw, reader.signal, {
			deadline: deadline.signal
		});
		await held.promise;
		deadline.abort();
		expect(page(await answer)).toMatchObject({
			status: 'partial',
			trails: [{ relationId: 3223968 }]
		});
		expect(reader.signal.aborted).toBe(false);
	});
	it('marks a page partial even when only the oversized cell failed', async () => {
		const source = new InMemorySquareSource({
			...golden,
			'trails/11/753/556': envelope({
				magic: 'OHTC',
				version: 1,
				method: 1,
				length: 1_048_577,
				payload: [1]
			})
		});
		expect(page(await readTrails(search, source, inflateRaw))).toMatchObject({
			status: 'partial',
			trails: [{ relationId: 3223968 }]
		});
	});

	it('gives no answer if every square failed, the search is too wide or it was canceled', async () => {
		const failed = Object.fromEntries(
			trailCells(search.boxes).map((tile) => [squareKey('trails', tile), 'unavailable' as const])
		);
		const source = new InMemorySquareSource(failed);
		expect(await readTrails(search, source, inflateRaw)).toEqual({ status: 'unavailable' });
		expect(await readTrails({ ...search, boxes: [] }, source, inflateRaw)).toEqual({
			status: 'unavailable'
		});
		expect(await readTrails(search, source, inflateRaw, AbortSignal.abort())).toEqual({
			status: 'unavailable'
		});
	});

	it('counts a crossing with both ends outside once, even in multiple squares', async () => {
		expect(await alongEquator(crossing(-1, 1))).toMatchObject({
			status: 'whole',
			trails: [{ relationId: 1, route: [{ longitude: -0.01 }, { longitude: 0.01 }] }]
		});
	});

	it('keeps a date-line route near the date line', async () => {
		const file = crossing(17999, -17999);
		expect(await alongEquator(file)).toEqual({ status: 'whole', trails: [] });
		expect(await alongEquator(file, 179.99)).toMatchObject({
			trails: [{ coordinate: { longitude: -180 } }]
		});
	});

	it('finds a crossing when both ends are outside the split date-line view', async () => {
		const narrow = trailSearch({
			center: { latitude: 0, longitude: 180 },
			bounds: { south: -0.001, north: 0.001, west: 179.999, east: 180.001 }
		});
		if (!narrow) throw new Error('Expected a narrow search.');
		const source = new InMemorySquareSource({ 'trails/11/0/360': crossing(17999, -17999) });
		expect(await readTrails(narrow, source, inflateRaw)).toMatchObject({
			status: 'whole',
			trails: [{ relationId: 1 }]
		});
	});
	it('offers neither an oversized hike nor a nameless one', async () => {
		expect(await alongEquator(crossing(-10, 10))).toEqual({ status: 'whole', trails: [] });
		expect(await alongEquator(crossing(-1, 1, ' '))).toEqual({ status: 'whole', trails: [] });
	});
});
