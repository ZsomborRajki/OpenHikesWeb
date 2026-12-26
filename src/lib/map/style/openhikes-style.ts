// TileProvider.swift. The OpenHikes maps share one drawing and two archives.
// OSM Carto is a separate raster source, absent from every other style.
// No glyph or sprite server. Text uses browser fonts, icons are local.
import { regionalUnits } from '#lib/general/units.ts';
import { RELIEF_MIN_ZOOM, RELIEF_TILE_SIZE } from '#lib/tiles/relief-grid.ts';
import { CARTO_SERVER, type TileArchives } from '#lib/tiles/tile-manifest.ts';
import { MAP_STYLES, type MapStyle } from '../map-style.ts';
import { groundLayers } from './ground-layers.ts';
import { labelLayers, placeLayer, waterNameLayer } from './label-layers.ts';
import { paletteFor } from './palettes.ts';
import { inPalette } from './layer-colors.ts';
import { lineLayers } from './line-layers.ts';
import { pointLayer } from './point-layers.ts';
import { roadLayers } from './road-layers.ts';
import type { StyleLayer } from './style-types.ts';
import { mapZoom } from './zoom-curves.ts';

export interface StyleOptions {
	readonly tileServer: string;
	readonly archives: TileArchives;
	/** The full locale formats heights. Its primary language selects map names. */
	readonly language: string;
	readonly mode: MapStyle;
	/** MapLibre's local protocol for the surface's terrain worker. */
	readonly reliefProtocol: string;
}

/**
 * The map's credits, as the iOS app gives them (TileAttribution.swift): the
 * OpenStreetMap credit links to its copyright page, as the OSM Foundation's
 * guidelines ask, and ESA WorldCover's to its CC BY 4.0 licence. MapLibre
 * writes a source's attribution into the page as HTML.
 */
export const OSM_COPYRIGHT = 'https://www.openstreetmap.org/copyright';
export const LAND_LICENSE = 'https://creativecommons.org/licenses/by/4.0/';
export const ELEVATION_LINK =
	'https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM';
const OSM = link(OSM_COPYRIGHT, '© OpenStreetMap contributors');
const MAP_ATTRIBUTION = [
	OSM,
	`Landcover ${link(LAND_LICENSE, '© ESA WorldCover (CC BY 4.0)')}`,
	'Icons © OpenStreetMap Carto'
].join(' · ');
const ELEVATION = link(ELEVATION_LINK, '© Copernicus DEM');

function link(href: string, text: string): string {
	return `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
}

interface TileSource {
	readonly type: 'vector' | 'raster';
	readonly tiles: readonly string[];
	readonly minzoom?: number;
	readonly maxzoom: number;
	readonly tileSize?: number;
	readonly attribution?: string;
}

export interface Style {
	readonly version: 8;
	readonly state: { readonly elevationFeet: { readonly default: boolean } };
	readonly name: string;
	readonly sources: Readonly<Record<string, TileSource>>;
	readonly layers: readonly StyleLayer[];
}

function carto(state: Style['state']): Style {
	return {
		version: 8,
		state,
		name: MAP_STYLES.carto.name,
		sources: {
			carto: {
				type: 'raster',
				tiles: [CARTO_SERVER + '/{z}/{x}/{y}.png'],
				tileSize: 256,
				maxzoom: 19,
				attribution: OSM
			}
		},
		layers: [{ id: 'carto', type: 'raster', source: 'carto' }]
	};
}

function sources({ tileServer, archives, mode, reliefProtocol }: StyleOptions): Style['sources'] {
	const tiles = (archive: string) => [`${tileServer}/${archive}/{z}/{x}/{y}.mvt`];
	const { basemap, extras } = archives;
	const { dark, relief } = MAP_STYLES[mode];
	return {
		basemap: {
			type: 'vector',
			tiles: tiles(basemap.name),
			minzoom: 0,
			maxzoom: basemap.maximumZoom,
			attribution: MAP_ATTRIBUTION
		},
		// The extras begin where the manifest says, which their TileJSON does not.
		...(extras && {
			extras: {
				type: 'vector',
				tiles: tiles(extras.name),
				minzoom: extras.minimumZoom,
				maxzoom: basemap.maximumZoom
			}
		}),
		...(relief && {
			relief: {
				type: 'raster',
				tiles: [reliefProtocol + '://' + (dark ? 'dark' : 'light') + '/{z}/{x}/{y}'],
				tileSize: RELIEF_TILE_SIZE,
				minzoom: RELIEF_MIN_ZOOM,
				maxzoom: 19,
				attribution: ELEVATION
			}
		})
	};
}

export function openHikesStyle(options: StyleOptions): Style {
	const { mode, language: locale, archives } = options;
	const state = { elevationFeet: { default: regionalUnits(locale).road !== 'metric' } };
	if (mode === 'carto') return carto(state);
	const language = new Intl.Locale(locale).language;
	const { name, relief } = MAP_STYLES[mode];
	const palette = paletteFor(mode);
	const terrain: StyleLayer = {
		id: 'relief',
		type: 'raster',
		source: 'relief',
		minzoom: mapZoom(RELIEF_MIN_ZOOM),
		paint: { 'raster-fade-duration': 0 }
	};
	const layers = [
		...groundLayers(relief ? [terrain] : []),
		...roadLayers(),
		...lineLayers(),
		...labelLayers(language),
		pointLayer('extras', language, locale),
		pointLayer('basemap', language, locale),
		waterNameLayer(language),
		placeLayer(language)
	];
	return {
		version: 8,
		state,
		name,
		sources: sources(options),
		layers: layers
			.filter((layer) => archives.extras !== null || layer.source !== 'extras')
			.map((layer) => inPalette(layer, palette))
			.map(withHaloOpacity)
	};
}

// VectorTileLabelStyle.swift gives the halo 90% opacity in either palette.
function withHaloOpacity(layer: StyleLayer): StyleLayer {
	const halo = layer.paint?.['text-halo-color'];
	if (typeof halo !== 'string') return layer;
	const rgb = [1, 3, 5].map((i) => Number.parseInt(halo.slice(i, i + 2), 16));
	return {
		...layer,
		paint: { ...layer.paint, 'text-halo-color': 'rgba(' + rgb.join(',') + ',0.9)' }
	};
}
