import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { InMemorySquareSource, squareKey } from '#lib/tiles/adapters/in-memory-square-source.ts';
import { envelope, packedFile, step, strings } from '#lib/tiles/packed-bytes.fixtures.ts';
import { CELLS, goldenCellFile } from './trail-cell.fixtures.ts';
import { trailCells } from './trail-cell-grid.ts';
import { readTrails } from './trail-cell-library.ts';

const search = {
	center: { latitude: 49.35, longitude: 8.27 },
	limit: 3,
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
		{ center: { latitude: 0, longitude }, limit: 10, boxes },
		new InMemorySquareSource(copies),
		inflateRaw
	);
}

describe('day hikes from the squares', () => {
	it('offers the nearest three by box center with their lines and facts', async () => {
		const answer = await readTrails(search, new InMemorySquareSource(golden), inflateRaw);
		expect(answer).toMatchObject({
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
		expect(await readTrails({ ...search, limit: 1 }, source, inflateRaw)).toMatchObject({
			status: 'partial',
			trails: [{ relationId: 3223968 }]
		});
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
		expect(await readTrails({ ...search, limit: 1 }, source, inflateRaw)).toMatchObject({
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

	it('offers neither an oversized hike nor a nameless one', async () => {
		expect(await alongEquator(crossing(-10, 10))).toEqual({ status: 'whole', trails: [] });
		expect(await alongEquator(crossing(-1, 1, ' '))).toEqual({ status: 'whole', trails: [] });
	});
});
