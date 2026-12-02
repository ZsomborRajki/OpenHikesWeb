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

/** The archives to draw, by the names the tile server's manifest gives them. */
export interface TileArchives {
	readonly basemap: string;
	readonly extras: string;
}

export interface StyleOptions {
	/** The tile server, with no slash at the end: "https://tiles.openhikes.app". */
	readonly tileServer: string;
	readonly archives: TileArchives;
	/** The reader's language, "de", for the names the map has in it. */
	readonly language: string;
}

const MAP_ATTRIBUTION =
	'© OpenStreetMap contributors · Landcover © ESA WorldCover (CC BY 4.0) · Icons © OpenStreetMap Carto';

export interface Style {
	readonly version: 8;
	readonly name: string;
	readonly sources: Readonly<Record<string, unknown>>;
	readonly layers: readonly StyleLayer[];
}

export function openHikesStyle({ tileServer, archives, language }: StyleOptions): Style {
	const tiles = (archive: string) => [`${tileServer}/${archive}/{z}/{x}/{y}.mvt`];
	return {
		version: 8,
		name: 'OpenHikes',
		sources: {
			basemap: {
				type: 'vector',
				tiles: tiles(archives.basemap),
				minzoom: 0,
				maxzoom: 15,
				attribution: MAP_ATTRIBUTION
			},
			// The extras begin at zoom 4, where their TileJSON says 0.
			extras: { type: 'vector', tiles: tiles(archives.extras), minzoom: 4, maxzoom: 15 }
		},
		layers: [
			...groundLayers(),
			...roadLayers(),
			...lineLayers(),
			...labelLayers(language),
			pointLayer('extras', language),
			pointLayer('basemap', language),
			waterNameLayer(language),
			placeLayer(language)
		]
	};
}
