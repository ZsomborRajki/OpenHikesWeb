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
		{ name: 'extras-20261124-16', generation: 2, minimumZoom: 4 }
	],
	routes: [{ name: 'routes-20261124-16', generation: 1, zoom: 11 }]
};

describe('tile manifest', () => {
	it('draws from the first archives of the schema and the generation the style reads', () => {
		expect(archivesIn(MANIFEST)).toEqual({
			basemap: 'planet-20261124',
			extras: 'extras-20261124-16'
		});
	});

	it('starts from the archives named when the site was built', () => {
		expect(DEFAULT_ARCHIVES).toEqual({ basemap: 'planet-20261201', extras: 'extras-20261201-11' });
	});

	it('finds nothing in a manifest with no basemap it can draw', () => {
		expect(archivesIn({ ...MANIFEST, basemaps: [{ name: 'planet-1', schema: 5 }] })).toBeNull();
	});

	it('finds nothing in a manifest with no extras it can draw', () => {
		expect(archivesIn({ ...MANIFEST, extras: [] })).toBeNull();
	});

	it('passes over an entry whose name could not be an archive’s', () => {
		const manifest = {
			...MANIFEST,
			basemaps: [
				{ name: '../../secrets', schema: 4 },
				{ name: 'planet-20261124', schema: 4 }
			]
		};

		expect(archivesIn(manifest)?.basemap).toBe('planet-20261124');
	});

	it.each([null, 'manifest', 7, { basemaps: 'planet' }, { basemaps: [null, 3] }])(
		'reads %j as no manifest',
		(manifest) => {
			expect(archivesIn(manifest)).toBeNull();
		}
	);
});
