//
// The OpenHikes map in its light colors, as a MapLibre style: the iOS app's
// default map mode, OpenStreetMap Carto's look, drawn from the owner's own
// tile server and nothing else.
//
// No `glyphs`: MapLibre sets text in the browser's own fonts. No `sprite`:
// the adapter loads each icon when the map first asks for it.
//

import { groundLayers } from './ground-layers.ts';
import { labelLayers, placeLayer, waterNameLayer } from './label-layers.ts';
import { lineLayers } from './line-layers.ts';
import { pointLayer } from './point-layers.ts';
import { roadLayers } from './road-layers.ts';
import type { StyleLayer } from './style-types.ts';

/** The archives to draw, by the names and zooms the tile server's manifest gives them. */
export interface TileArchives {
	readonly basemap: { readonly name: string; readonly maximumZoom: number };
	/** `null` where the manifest lists none the style can read: the basemap is drawn alone. */
	readonly extras: { readonly name: string; readonly minimumZoom: number } | null;
}

export interface StyleOptions {
	/** The tile server, with no slash at the end: "https://tiles.openhikes.app". */
	readonly tileServer: string;
	readonly archives: TileArchives;
	/** The reader's language, "de", for the names the map has in it. */
	readonly language: string;
}

/**
 * The map's credits, as the iOS app gives them (TileAttribution.swift): the
 * OpenStreetMap credit links to its copyright page, as the OSM Foundation's
 * guidelines ask, and ESA WorldCover's to its CC BY 4.0 licence. MapLibre
 * writes a source's attribution into the page as HTML.
 */
const MAP_ATTRIBUTION = [
	link('https://www.openstreetmap.org/copyright', '© OpenStreetMap contributors'),
	`Landcover ${link('https://creativecommons.org/licenses/by/4.0/', '© ESA WorldCover (CC BY 4.0)')}`,
	'Icons © OpenStreetMap Carto'
].join(' · ');

function link(href: string, text: string): string {
	return `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
}

export interface Style {
	readonly version: 8;
	readonly name: string;
	readonly sources: Readonly<Record<string, unknown>>;
	readonly layers: readonly StyleLayer[];
}

export function openHikesStyle({ tileServer, archives, language }: StyleOptions): Style {
	const tiles = (archive: string) => [`${tileServer}/${archive}/{z}/{x}/{y}.mvt`];
	const { basemap, extras } = archives;
	const layers = [
		...groundLayers(),
		...roadLayers(),
		...lineLayers(),
		...labelLayers(language),
		pointLayer('extras', language),
		pointLayer('basemap', language),
		waterNameLayer(language),
		placeLayer(language)
	];
	return {
		version: 8,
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
