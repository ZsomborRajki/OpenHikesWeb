//
// The OpenHikes map in either appearance, as a MapLibre style: the iOS app's
// default map mode, OpenStreetMap Carto's look, drawn from the owner's own
// tile server and nothing else.
//
// No `glyphs`: MapLibre sets text in the browser's own fonts. No `sprite`:
// the adapter loads each icon when the map first asks for it.
//

import { regionalUnits } from '#lib/general/units.ts';
import type { TileArchives } from '#lib/tiles/tile-manifest.ts';
import { darkLayer } from './dark-layer.ts';
import { groundLayers } from './ground-layers.ts';
import { labelLayers, placeLayer, waterNameLayer } from './label-layers.ts';
import { lineLayers } from './line-layers.ts';
import { pointLayer } from './point-layers.ts';
import { roadLayers } from './road-layers.ts';
import type { StyleLayer } from './style-types.ts';

export interface StyleOptions {
	/** The tile server, with no slash at the end: "https://tiles.openhikes.app". */
	readonly tileServer: string;
	readonly archives: TileArchives;
	/** The full locale formats heights. Its primary language selects map names. */
	readonly language: string;
	readonly dark?: boolean;
}

/**
 * The map's credits, as the iOS app gives them (TileAttribution.swift): the
 * OpenStreetMap credit links to its copyright page, as the OSM Foundation's
 * guidelines ask, and ESA WorldCover's to its CC BY 4.0 licence. MapLibre
 * writes a source's attribution into the page as HTML.
 */
export const OSM_COPYRIGHT = 'https://www.openstreetmap.org/copyright';
export const LAND_LICENSE = 'https://creativecommons.org/licenses/by/4.0/';
const MAP_ATTRIBUTION = [
	link(OSM_COPYRIGHT, '© OpenStreetMap contributors'),
	`Landcover ${link(LAND_LICENSE, '© ESA WorldCover (CC BY 4.0)')}`,
	'Icons © OpenStreetMap Carto'
].join(' · ');

function link(href: string, text: string): string {
	return `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
}

export interface Style {
	readonly version: 8;
	readonly state: { readonly elevationFeet: { readonly default: boolean } };
	readonly name: string;
	readonly sources: Readonly<Record<string, unknown>>;
	readonly layers: readonly StyleLayer[];
}

export function openHikesStyle({
	tileServer,
	archives,
	language: locale,
	dark = false
}: StyleOptions): Style {
	const language = new Intl.Locale(locale).language;
	const tiles = (archive: string) => [`${tileServer}/${archive}/{z}/{x}/{y}.mvt`];
	const { basemap, extras } = archives;
	const carto = [
		...groundLayers(),
		...roadLayers(),
		...lineLayers(),
		...labelLayers(language),
		pointLayer('extras', language, locale),
		pointLayer('basemap', language, locale),
		waterNameLayer(language),
		placeLayer(language)
	];
	const layers = (dark ? carto.map(darkLayer) : carto).map(withHaloOpacity);
	return {
		version: 8,
		state: { elevationFeet: { default: regionalUnits(locale).road !== 'metric' } },
		name: 'OpenHikes',
		sources: {
			basemap: {
				type: 'vector',
				tiles: tiles(basemap.name),
				minzoom: 0,
				maxzoom: basemap.maximumZoom,
				attribution: MAP_ATTRIBUTION
			},
			// The extras begin where the manifest says, which their TileJSON does not.
			...(extras === null
				? {}
				: {
						extras: {
							type: 'vector',
							tiles: tiles(extras.name),
							minzoom: extras.minimumZoom,
							maxzoom: basemap.maximumZoom
						}
					})
		},
		// Without extras, what is drawn from them is left out, and the basemap is drawn alone.
		layers: extras === null ? layers.filter((layer) => layer.source !== 'extras') : layers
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
