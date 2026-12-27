import { readFileSync } from 'node:fs';
import { createExpression, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import type { TileArchives } from '#lib/tiles/tile-manifest.ts';
import { MAP_STYLES, type MapStyle } from '../map-style.ts';
import { openHikesStyle } from './openhikes-style.ts';
import { pointIconIds } from './point-layers.ts';

const ARCHIVES: TileArchives = {
	basemap: { name: 'planet-20261124', maximumZoom: 15 },
	extras: { name: 'extras-20261124-16', minimumZoom: 4 }
};

const STYLE = styleOf(ARCHIVES);

function styleOf(archives: TileArchives, mode: MapStyle = 'openhikes') {
	return openHikesStyle({
		tileServer: 'https://tiles.openhikes.app',
		archives,
		language: 'de',
		mode,
		reliefProtocol: 'localrelief'
	});
}

function errorsIn(style: ReturnType<typeof styleOf>): string[] {
	return validateStyleMin(style as unknown as Parameters<typeof validateStyleMin>[0]).map(
		(error) => error.message
	);
}

function layer(id: string, style = STYLE) {
	const found = style.layers.find((candidate) => candidate.id === id);
	if (found === undefined) throw new Error(`No layer "${id}".`);
	return found;
}

function expectTileOrigins(style: typeof STYLE, mode: MapStyle) {
	const origin =
		mode === 'carto' ? 'https://tile.openstreetmap.org' : 'https://tiles.openhikes.app';
	for (const [name, source] of Object.entries(style.sources)) {
		expect(source.tiles.length).toBeGreaterThan(0);
		for (const tile of source.tiles) {
			const url = new URL(tile);
			if (name === 'relief') expect(url.protocol).toBe('localrelief:');
			else expect(url.origin).toBe(origin);
		}
	}
}

describe('the OpenHikes style', () => {
	it.each(['maplibre-gl', 'maplibre-gl-worker'])(
		'validates with the style spec bundled in %s',
		(bundle) => {
			// npm can resolve a newer compatible spec than the one the browser bundle was built with.
			const map = new URL(bundle + '.mjs.map', import.meta.resolve('maplibre-gl'));
			const { sources, sourcesContent } = JSON.parse(readFileSync(map, 'utf8')) as {
				sources: string[];
				sourcesContent: string[];
			};
			const spec = import.meta.resolve('@maplibre/maplibre-gl-style-spec');
			const reference = 'reference/v8.json.mjs';
			const index = sources.findIndex((path) => path.endsWith('/' + reference));
			expect(sourcesContent[index]).toBe(readFileSync(new URL(reference, spec), 'utf8'));
		}
	);

	it.each(Object.keys(MAP_STYLES) as MapStyle[])(
		'validates %s with MapLibre with and without extras',
		(mode) => {
			for (const archives of [ARCHIVES, { ...ARCHIVES, extras: null }]) {
				const style = styleOf(archives, mode);
				expect(errorsIn(style)).toEqual([]);
				expect(style.name).toBe(MAP_STYLES[mode].name);
				expectTileOrigins(style, mode);
				expect('relief' in style.sources).toBe(MAP_STYLES[mode].relief);
			}
		}
	);

	it('uses the official Standard raster source alone for Carto', () => {
		const style = styleOf(ARCHIVES, 'carto');
		expect(Object.keys(style.sources)).toEqual(['carto']);
		expect(style.sources.carto).toMatchObject({
			type: 'raster',
			tileSize: 256,
			maxzoom: 19,
			tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png']
		});
		expect(style.sources.carto?.attribution).toContain('© OpenStreetMap contributors');
		expect(style.layers).toEqual([{ id: 'carto', type: 'raster', source: 'carto' }]);
	});

	it.each(['dark', 'terrainDark'] as const)(
		'uses the dark ground, roads, names and symbols on %s',
		(mode) => {
			const style = styleOf(ARCHIVES, mode);
			expect(layer('earth', style).paint?.['fill-color']).toBe('#1C1E20');
			expect(layer('water', style).paint?.['fill-color']).toBe('#215275');
			expect(layer('path-ground-footway', style).paint?.['line-color']).toBe('#F28470');
			expect(layer('rail-dashes', style).paint?.['line-color']).toBe('#111315');
			expect(layer('roads-ground-surface', style).paint?.['line-color']).toContainEqual(
				expect.arrayContaining(['#4D5157'])
			);
			expect(layer('service-ground-casing', style).paint?.['line-color']).toContain('#0E0F11');
			expect(layer('path-band', style).paint?.['line-color']).toBe('#0F1113');
			expect(layer('places', style).paint?.['text-color']).toContain('#ECEEF0');
			expect(layer('road-names', style).paint?.['text-color']).toBe('#D9DCDF');
			const geometry = (map: typeof STYLE) =>
				map.layers.map((entry) => ({ ...entry, paint: null }));
			expect(geometry(style)).toEqual(
				geometry(styleOf(ARCHIVES, mode === 'dark' ? 'openhikes' : 'terrain'))
			);
			expect(JSON.stringify(layer('points-basemap', style).paint)).toContain('#96A4F0');
			expect(layer('points-extras', style).filter).toEqual(layer('points-extras').filter);
		}
	);

	it.each(['terrain', 'terrainDark'] as const)(
		'lights %s above land and below water, paths and labels',
		(mode) => {
			const style = styleOf(ARCHIVES, mode);
			const layers = style.layers.map((l) => l.id);
			const tint = mode === 'terrain' ? 'light' : 'dark';
			expect(style.sources.relief).toMatchObject({
				type: 'raster',
				minzoom: 11,
				tileSize: 256,
				tiles: ['localrelief://' + tint + '/{z}/{x}/{y}']
			});
			expect(style.sources.relief?.attribution).toContain('Copernicus DEM');
			expect(layer('relief', style).minzoom).toBe(10);
			expect(layers.indexOf('relief')).toBeGreaterThan(layers.indexOf('parks'));
			expect(layers.indexOf('relief')).toBeLessThan(layers.indexOf('water-glow'));
		}
	);

	it('only lightens the ground in the terrain palette', () => {
		const style = styleOf(ARCHIVES, 'terrain');
		expect(layer('earth', style).paint?.['fill-color']).toBe('#F4F3EC');
		expect(layer('landcover', style).paint?.['fill-color']).toContain('#CFE4C3');
		expect(layer('roads-ground-surface', style)).toEqual(layer('roads-ground-surface'));
		expect(layer('places', style)).toEqual(layer('places'));
		expect(layer('earth').paint?.['fill-color']).toBe('#F2EFE9');
	});

	it.each(['peak', 'alpine_hut'])(
		'formats %s labels in the selected unit on either archive',
		(kind) => {
			const style = openHikesStyle({
				language: 'en-US',
				tileServer: 'https://tiles.openhikes.app',
				archives: ARCHIVES,
				mode: 'dark',
				reliefProtocol: 'localrelief'
			});
			expect(style.state.elevationFeet.default).toBe(true);
			expect(STYLE.state.elevationFeet.default).toBe(false);
			for (const layer of style.layers.filter((l) => l.id.startsWith('points-'))) {
				const expression = createExpression(layer.layout?.['text-field'], 'text-field');
				if (expression.result === 'error') throw new Error('Invalid point label');
				const read = (elevationFeet: boolean): unknown =>
					expression.value.evaluate(
						{ zoom: 17, globalState: { elevationFeet } },
						{ type: 1, properties: { kind, name: 'Peak', elevation: 721 } }
					);
				expect(read(true)).toBe('Peak\n2,365 ft');
				expect(read(false)).toBe('Peak\n721 m');
			}
		}
	);
	it('names every layer once', () => {
		const ids = STYLE.layers.map((candidate) => candidate.id);

		expect(new Set(ids).size).toBe(ids.length);
	});

	it('draws from the archives it is given, on the tile server alone', () => {
		expect(STYLE.sources).toMatchObject({
			basemap: {
				tiles: ['https://tiles.openhikes.app/planet-20261124/{z}/{x}/{y}.mvt'],
				maxzoom: 15
			},
			extras: {
				tiles: ['https://tiles.openhikes.app/extras-20261124-16/{z}/{x}/{y}.mvt'],
				minzoom: 4
			}
		});
		expect(JSON.stringify(STYLE)).not.toMatch(/glyphs|sprite/);
	});

	it('takes each archive’s zooms from the manifest', () => {
		const style = styleOf({
			basemap: { name: 'planet-1', maximumZoom: 14 },
			extras: { name: 'extras-1', minimumZoom: 13 }
		});

		expect(style.sources).toMatchObject({
			basemap: { maxzoom: 14 },
			extras: { minzoom: 13, maxzoom: 14 }
		});
	});

	it('draws the basemap alone, and is still a style MapLibre accepts, with no extras', () => {
		const style = styleOf({ ...ARCHIVES, extras: null });

		expect(Object.keys(style.sources)).toEqual(['basemap']);
		expect(style.layers).toEqual(STYLE.layers.filter((candidate) => candidate.source !== 'extras'));
		expect(errorsIn(style)).toEqual([]);
	});

	it('links the OpenStreetMap credit to its copyright page, and ESA WorldCover’s to its licence', () => {
		const attribution = STYLE.sources.basemap?.attribution;

		expect(attribution).toContain(
			'<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>'
		);
		expect(attribution).toContain('href="https://creativecommons.org/licenses/by/4.0/"');
	});

	it('paints the ground, the roads, the lines, then the names, in the app’s order', () => {
		const ids = STYLE.layers.map((candidate) => candidate.id);
		const order = [
			'background',
			'water',
			'buildings',
			'roads-tunnel-surface',
			'path-ground-footway',
			'roads-bridge-surface',
			'rail',
			'border-country',
			'water-names',
			'places'
		];

		expect(order.map((id) => ids.indexOf(id))).toEqual(
			[...order.map((id) => ids.indexOf(id))].sort((a, b) => a - b)
		);
		expect(ids.at(-1)).toBe('places');
	});

	it('keeps the iOS app’s Carto colors', () => {
		expect(layer('background').paint).toEqual({ 'background-color': '#AAD3DF' });
		expect(layer('earth').paint).toEqual({ 'fill-color': '#F2EFE9' });
		expect(layer('path-ground-footway').paint?.['line-color']).toBe('#FA8072');
		expect(layer('path-ground-track').paint?.['line-color']).toBe('#996600');
	});

	it('draws a footway from Carto zoom 14, one zoom shallower in MapLibre’s', () => {
		expect(layer('path-ground-footway').minzoom).toBe(13);
		expect(layer('path-ground-footway-closed').minzoom).toBe(14);
	});

	it('names things in the reader’s language where the map has it', () => {
		expect(JSON.stringify(layer('places').layout)).toContain('"name:de"');
	});

	it('asks for an icon only where a point has one', () => {
		const icons = pointIconIds();

		expect(icons).toContain('carto-natural-peak--D08F55');
		expect(icons.every((id) => /^carto-[a-z_-]+--[0-9A-F]{6}$/.test(id))).toBe(true);
	});
});
