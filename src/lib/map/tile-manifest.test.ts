import { describe, expect, it } from 'vitest';
import { archivesIn, DEFAULT_ARCHIVES } from './tile-manifest.ts';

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
	routes: [{ name: 'routes-20261124-16', generation: 1, zoom: 11 }]
};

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
});
