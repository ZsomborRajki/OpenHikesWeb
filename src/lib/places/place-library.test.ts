import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { aHike } from '#lib/hikes/hike.fixtures.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { InMemorySquareSource } from '#lib/tiles/adapters/in-memory-square-source.ts';
import { packedFile, step, strings } from '#lib/tiles/packed-bytes.fixtures.ts';
import { decodePlaces, KINDS, type Place } from './place-square.ts';
import { areaSearch, samePosition, stopSearch, corridor, type Search } from './place-search.ts';
import { phone, website } from './place-facts.ts';
import { readPlaces } from './place-library.ts';

const file = readFileSync(new URL('./fixtures/9-192-137.bin', import.meta.url));
const source = new InMemorySquareSource({ 'places/9/192/137': file });
const signal = new AbortController().signal;
function required(search: Search | null) {
	if (!search) throw new Error('Expected a search');
	return search;
}
function point(longitude: number, latitude = 0) {
	return { latitude, longitude };
}
function place(longitude: number, latitude = 0): Place {
	return {
		...point(longitude, latitude),
		box: { west: longitude, east: longitude, south: latitude, north: latitude },
		id: '0/1',
		kind: KINDS[0],
		name: 'Summit',
		tags: new Map()
	};
}
function square(...body: number[]) {
	return packedFile('OHPS', 2, Uint8Array.from([1, ...strings(['natural', 'spring']), 1, ...body]));
}
describe('OpenStreetMap places', () => {
	it('finds stop names with six decimal precision and bounds the squares of a link', async () => {
		const result = await readPlaces(
			stopSearch([point(12.134025, 47.124152)]),
			source,
			inflateRaw,
			signal
		);
		expect(result.rows.map((row) => row.place.name)).toEqual(['Richterhütte']);
		expect(stopSearch([point(0)]).tiles).toHaveLength(4);
		const scattered = stopSearch([0, 3, 6, 9, 12].map((x) => point(x, 40)));
		expect(scattered.partial).toBe(true);
		expect(scattered.tiles).toHaveLength(16);
		expect(scattered.tiles.slice(0, 5).map((tile) => tile.x)).toEqual([180, 183, 186, 189, 192]);
		expect(stopSearch([point(180)]).measure(place(-180))).not.toBeNull();
		expect(samePosition(point(180), point(-180))).toBe(true);
	});
	it.each([30000, 150000])(
		'keeps every result on a compact %i-point circuit and yields while searching',
		async (count) => {
			const route = Array.from({ length: count }, (_, i) => {
				const angle = (i * 2 * Math.PI) / (count - 1);
				return point(8.375 + 0.008 * Math.cos(angle), 49.025 + 0.008 * Math.sin(angle));
			});
			const local = new InMemorySquareSource({
				'places/9/188/139': readFileSync(new URL('./fixtures/9-188-139.bin', import.meta.url))
			});
			let turns = 0;
			const { rows, partial } = await readPlaces(route, local, inflateRaw, signal, () => {
				turns++;
				return turns % 100 === 1 ? Promise.resolve() : undefined;
			});
			expect(turns).toBeGreaterThan(count / 128);
			expect(partial).toBe(false);
			expect(rows).toHaveLength(70);
			expect(rows[0]?.place.id).toBe('0/14214202299');
			expect(rows.at(-1)?.place.id).toBe('1/1157459751');
		}
	);
	it('cancels while indexing and refuses an excessive geographic extent', async () => {
		const request = new AbortController();
		const route = Array.from({ length: 2000 }, () => point(0));
		let calls = 0;
		await expect(
			readPlaces(route, source, inflateRaw, request.signal, () => {
				calls++;
				if (calls === 2) request.abort();
				request.signal.throwIfAborted();
				return undefined;
			})
		).rejects.toThrow();
		expect(calls).toBe(2);
		await expect(readPlaces([point(0), point(50)], source, inflateRaw, signal)).rejects.toThrow(
			RangeError
		);
	});
	it('reads the app’s actual square including a hut and its contact tags', async () => {
		const places = await decodePlaces(file, inflateRaw);
		expect(places).toHaveLength(7278);
		const multiple = places.filter((p) =>
			['Straubinger Haus', 'Campingplatz Tettenhausen'].includes(p.name)
		);
		expect(multiple.map((p) => phone(p.tags))).toEqual(['+4986811622', '+4353756429']);
		const hut = places.find((p) => p.id === '1/25439465');
		expect(hut).toMatchObject({
			latitude: 47.124152,
			longitude: 12.134024,
			name: 'Richterhütte',
			kind: { symbol: 'shelter' }
		});
		expect(website(hut?.tags ?? new Map<string, string>())?.hostname).toBe('www.richterhuette.com');
		expect(phone(hut?.tags ?? new Map<string, string>())).toBe('+4365647328');
		for (const kind of KINDS)
			expect(
				readFileSync(
					new URL('../../../static/map/icons/carto-' + kind.icon + '.svg', import.meta.url)
				).length
			).toBeGreaterThan(0);
	});
	it('returns only places in reach and sorts them by the nearest walked step', async () => {
		const search = required(await corridor(aHike().route));
		expect(search.tiles).toEqual([{ zoom: 9, x: 192, y: 137 }]);
		const result = await readPlaces(search, source, inflateRaw, signal);
		expect(result.partial).toBe(false);
		expect(result.rows).toHaveLength(25);
		expect(result.rows.slice(0, 3).map((r) => r.place.name)).toEqual([
			'Viewpoint',
			'Viewpoint',
			'Spring'
		]);
		const knogel = result.rows.find((r) => r.place.name === 'Knogel');
		expect(knogel?.meters).toBeCloseTo(2696.97, 1);
		expect(knogel?.off).toBeCloseTo(268.14, 1);
	});
	it('measures a sparse step over the seam, a zero step and a pause without measuring the gap', async () => {
		const search = required(
			await corridor([
				point(179.99),
				point(-179.99),
				{ ...point(1), startsSegment: true },
				point(1)
			])
		);
		expect((await search.measure(place(-180)))?.meters).toBeCloseTo(1111.95, 1);
		expect((await search.measure(place(1)))?.meters).toBeCloseTo(2223.9, 1);
		expect(await search.measure(place(90))).toBeNull();
		expect(await corridor([point(0), point(50)])).toBeNull();
	});
	it('searches only the visible rectangle, wrapping columns and keeping a building reaching inside', async () => {
		const area = {
			center: point(180),
			bounds: { west: 179.95, east: 180.05, south: -0.01, north: 0.01 }
		};
		const search = required(areaSearch(area));
		expect(search.tiles.map((t) => t.x)).toEqual([359, 0, 359, 0]);
		expect((await search.measure(place(-179.99)))?.off).toBeNull();
		expect(search.measure(place(-179.94))).toBeNull();
		const building = place(179.94);
		expect(search.measure({ ...building, box: { ...building.box, east: 179.96 } })).not.toBeNull();
		expect(areaSearch({ ...area, bounds: { ...area.bounds, north: 1 } })).toBeNull();
	});
	it('keeps one copy of a place beside missing, broken or refused squares', async () => {
		const search = required(
			areaSearch({
				center: point(0),
				bounds: { west: -0.05, east: 0.05, north: 0.05, south: -0.05 }
			})
		);
		const spring = square(0, ...step(1), 0, 0, 0, 0, 1, 0, 1);
		const result = await readPlaces(
			search,
			new InMemorySquareSource({
				'places/9/179/89': spring,
				'places/9/179/90': spring,
				'places/9/180/89': 'unavailable',
				'places/9/180/90': square(0)
			}),
			inflateRaw,
			signal
		);
		expect(result.partial).toBe(true);
		expect(result.rows).toHaveLength(1);
		expect(result.rows[0]?.place.name).toBe('Spring');
		expect(await readPlaces(search, source, inflateRaw, signal)).toEqual({
			partial: false,
			rows: []
		});
		await expect(readPlaces(search, source, inflateRaw, AbortSignal.abort())).rejects.toThrow();
	});
	it('rejects invalid codes, IDs, positions, tags and trailing bytes', async () => {
		for (const body of [
			[3],
			[0, 0],
			[0, 2, 0, 0, 91],
			[0, 2, 0, 0, 0, 0, 2, 0, 1, 0, 1],
			[0, 2, 0, 0, 0, 0, 0, 1]
		])
			await expect(decodePlaces(square(...body), inflateRaw)).rejects.toThrow();
	});
	it('validates contact aliases before turning them into links', () => {
		for (const value of [
			'javascript:alert(1)',
			'https://user:pass@example.org',
			'//example.org',
			'https://?',
			'https://example.org/a b'
		])
			expect(website(new Map([['url', value]]))).toBeNull();
		for (const value of ['+', '1', '+1234(0)555', '#123', '+123*42', '1234567890123456'])
			expect(phone(new Map([['phone', value]]))).toBeNull();
		expect(phone(new Map([['phone', '+49 (0) 8661 1234; +49 1234']]))).toBe('+4986611234');
		expect(phone(new Map([['phone', '#123; +49 1234']]))).toBe('+491234');
		expect(phone(new Map([['contact:phone', '+1 (555) 123-4567']]))).toBe('+15551234567');
		expect(website(new Map([['contact:website', 'https://example.org/']]))?.hostname).toBe(
			'example.org'
		);
	});
});
