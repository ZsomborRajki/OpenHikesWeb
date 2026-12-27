import { describe, expect, it } from 'vitest';
import { archivesIn, DEFAULT_ARCHIVES, squareListingIn, squarePath } from './tile-manifest.ts';

/** The server's manifest as it was on 2026-11-27, with a newer build of each at its head. */
const MANIFEST = {
	version: 1,
	revision: 14,
	basemaps: [
		{ name: 'planet-20261201', schema: 5, maximumZoom: 15 },
		{ name: 'planet-20261124', schema: 4, maximumZoom: 15 }
	],
	extras: [
		{ name: 'extras-20261201-00', generation: 3, minimumZoom: 4 },
		{ name: 'extras-20261124-16', generation: 2, minimumZoom: 6 }
	],
	trails: [{ name: 'trails-20261124-16', generation: 1, zoom: 11 }],
	routes: [{ name: 'routes-20261124-16', generation: 1, zoom: 11 }],
	routing: [
		{ name: 'routing-20261208-00', generation: 2, zoom: 12 },
		{ name: 'routing-20261201-11', generation: 1, zoom: 12 }
	],
	elevation: [{ name: 'elevation-20261126-20', generation: 1, zoom: 12 }]
};

/** The tile over the Königssee, where the trail graph's tests are read. */
const KOENIGSSEE = { zoom: 12, x: 2195, y: 1428 };

function routingArchiveIn(manifest: unknown): string | null {
	return squareListingIn(manifest)?.archives.get('routing') ?? null;
}

describe('tile manifest', () => {
	it('draws from the first basemap of the style’s schema and the first extras of a generation it knows', () => {
		expect(archivesIn(MANIFEST)).toEqual({
			basemap: { name: 'planet-20261124', maximumZoom: 15 },
			extras: { name: 'extras-20261124-16', minimumZoom: 6 }
		});
	});

	it('starts from the archives named when the site was built', () => {
		expect(DEFAULT_ARCHIVES).toEqual({
			basemap: { name: 'planet-20261201', maximumZoom: 15 },
			extras: { name: 'extras-20261201-11', minimumZoom: 4 }
		});
	});

	it('draws an earlier generation of the extras, which only lacks what later ones added', () => {
		const manifest = {
			...MANIFEST,
			extras: [{ name: 'extras-20261117', generation: 1, minimumZoom: 13 }]
		};

		expect(archivesIn(manifest)?.extras).toEqual({ name: 'extras-20261117', minimumZoom: 13 });
	});

	it.each([
		['none listed', []],
		['only a later generation', [{ name: 'extras-1', generation: 3, minimumZoom: 4 }]]
	])('draws the basemap alone with %s of the extras', (_, extras) => {
		expect(archivesIn({ ...MANIFEST, extras })).toEqual({
			basemap: { name: 'planet-20261124', maximumZoom: 15 },
			extras: null
		});
	});

	it('takes the deepest zoom of the basemap from the manifest', () => {
		const manifest = { ...MANIFEST, basemaps: [{ name: 'planet-1', schema: 4, maximumZoom: 14 }] };

		expect(archivesIn(manifest)?.basemap).toEqual({ name: 'planet-1', maximumZoom: 14 });
	});

	it.each([
		['of another schema', { name: 'planet-1', schema: 5, maximumZoom: 15 }],
		['with no zoom', { name: 'planet-1', schema: 4 }],
		['with a zoom past any there is', { name: 'planet-1', schema: 4, maximumZoom: 31 }],
		['with half a zoom', { name: 'planet-1', schema: 4, maximumZoom: 14.5 }]
	])('finds nothing in a manifest whose only basemap is %s', (_, basemap) => {
		expect(archivesIn({ ...MANIFEST, basemaps: [basemap] })).toBeNull();
	});

	it('finds nothing in a manifest of another version', () => {
		expect(archivesIn({ ...MANIFEST, version: 2 })).toBeNull();
	});

	it.each(['../../secrets', 'Planet-1', 'planet--1', '-planet', 'planet-', 'a'.repeat(65)])(
		'passes over an entry named %j, which could not be an archive’s',
		(name) => {
			const manifest = {
				...MANIFEST,
				basemaps: [
					{ name, schema: 4, maximumZoom: 15 },
					{ name: 'planet-20261124', schema: 4, maximumZoom: 15 }
				]
			};

			expect(archivesIn(manifest)?.basemap.name).toBe('planet-20261124');
		}
	);

	it.each([
		null,
		'manifest',
		7,
		{ version: 1, basemaps: 'planet' },
		{ version: 1, basemaps: [null, 3] }
	])('reads %j as no manifest', (manifest) => {
		expect(archivesIn(manifest)).toBeNull();
	});

	it('reads the squares from the first archive of each set’s generation and zoom', () => {
		expect(squareListingIn(MANIFEST)).toEqual({
			revision: 14,
			archives: new Map([
				['routing', 'routing-20261201-11'],
				['elevation', 'elevation-20261126-20'],
				['trails', 'trails-20261124-16'],
				['routes', 'routes-20261124-16']
			])
		});
	});

	it('asks for a square of heights at its column and row, as a tile of zoom 12', () => {
		const listing = squareListingIn(MANIFEST);

		expect(listing && squarePath(listing, 'elevation', { zoom: 12, x: 1543, y: 338 })).toBe(
			'elevation-20261126-20/12/1543/338.bin'
		);
	});

	it('asks for a square at its zoom, column and row, under the extension the server gives it', () => {
		const listing = squareListingIn(MANIFEST);

		expect(listing && squarePath(listing, 'routing', KOENIGSSEE)).toBe(
			'routing-20261201-11/12/2195/1428.bin'
		);
	});

	it.each([
		['another zoom', { zoom: 11, x: 1097, y: 714 }],
		['a column past the last', { zoom: 12, x: 4096, y: 0 }],
		['a row before the first', { zoom: 12, x: 0, y: -1 }],
		['half a column', { zoom: 12, x: 2195.5, y: 1428 }]
	])('asks for no square at %s', (_, tile) => {
		const listing = squareListingIn(MANIFEST);

		expect(listing && squarePath(listing, 'routing', tile)).toBeNull();
	});

	it.each([
		['no list of the set', undefined],
		['an empty list', []],
		['only a later generation', [{ name: 'routing-20261208-00', generation: 2, zoom: 12 }]],
		['only another zoom', [{ name: 'routing-20261201-11', generation: 1, zoom: 10 }]],
		['only another set’s archive', [{ name: 'routes-20261201-11', generation: 1, zoom: 12 }]],
		['only a name off the rule', [{ name: 'routing-../manifest', generation: 1, zoom: 12 }]],
		['only a name with an empty part', [{ name: 'routing--1', generation: 1, zoom: 12 }]],
		['only a name the set merely starts', [{ name: 'routings-1', generation: 1, zoom: 12 }]]
	])('reads no squares of a set from a manifest with %s', (_, routing) => {
		const listing = squareListingIn({ ...MANIFEST, routing });

		expect(listing?.archives.has('routing')).toBe(false);
		expect(listing && squarePath(listing, 'routing', KOENIGSSEE)).toBeNull();
	});

	it('takes an archive named after the set alone', () => {
		expect(
			routingArchiveIn({ ...MANIFEST, routing: [{ name: 'routing', generation: 1, zoom: 12 }] })
		).toBe('routing');
	});

	it('reads no squares from a manifest of another version, though it is a manifest', () => {
		expect(squareListingIn({ ...MANIFEST, version: 2 })).toEqual({
			revision: 14,
			archives: new Map()
		});
	});

	it.each([null, 'manifest', { version: 1 }, { ...MANIFEST, revision: '14' }])(
		'reads %j as no list of squares',
		(manifest) => {
			expect(squareListingIn(manifest)).toBeNull();
		}
	);
});
