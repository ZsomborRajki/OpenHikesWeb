import { createExpression, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import type { TileArchives } from '#lib/tiles/tile-manifest.ts';
import { openHikesStyle } from './openhikes-style.ts';
import { pointIconIds } from './point-layers.ts';

const ARCHIVES: TileArchives = {
	basemap: { name: 'planet-20261124', maximumZoom: 15 },
	extras: { name: 'extras-20261124-16', minimumZoom: 4 }
};

const STYLE = styleOf(ARCHIVES);

function styleOf(archives: TileArchives, dark = false) {
	return openHikesStyle({
		tileServer: 'https://tiles.openhikes.app',
		archives,
		dark,
		language: 'de'
	});
}

function errorsIn(style: ReturnType<typeof styleOf>): string[] {
	return validateStyleMin(style as unknown as Parameters<typeof validateStyleMin>[0]).map(
		(error) => error.message
	);
}

function layer(id: string) {
	const found = STYLE.layers.find((candidate) => candidate.id === id);
	if (found === undefined) throw new Error(`No layer "${id}".`);
	return found;
}

describe('the OpenHikes style', () => {
	it('is a style MapLibre accepts, every expression in it', () => {
		expect(errorsIn(STYLE)).toEqual([]);
		const night = styleOf(ARCHIVES, true);
		expect(errorsIn(night)).toEqual([]);
		expect(errorsIn(styleOf({ ...ARCHIVES, extras: null }, true))).toEqual([]);
		const geometry = (style: typeof STYLE) =>
			style.layers.map((layer) => ({ ...layer, paint: null }));
		expect(geometry(night)).toEqual(geometry(STYLE));
	});

	it.each(['peak', 'alpine_hut'])(
		'formats %s labels in the selected unit on either archive',
		(kind) => {
			const style = openHikesStyle({
				language: 'en-US',
				tileServer: 'https://tiles.openhikes.app',
				archives: ARCHIVES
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
		const { attribution } = STYLE.sources.basemap as { attribution: string };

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
