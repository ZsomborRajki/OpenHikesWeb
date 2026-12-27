// The OpenHikes maps have the same roads, symbols and geometry. Repaint
// them in place so the current tiles, labels and hiking routes stay put.
// Only the relief source and its layer appear or disappear between them.
import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import { TILE_SERVER, type TileArchives } from '#lib/tiles/tile-manifest.ts';
import type { MapStyle } from '../map-style.ts';
import { openHikesStyle } from '../style/openhikes-style.ts';

export function styleOf(
	archives: TileArchives,
	language: string,
	mode: MapStyle,
	reliefProtocol: string,
	feet = false
): StyleSpecification {
	const style = openHikesStyle({
		tileServer: TILE_SERVER,
		archives,
		mode,
		reliefProtocol,
		language
	}) as unknown as StyleSpecification;
	const relief = style.sources.relief;
	if (feet && relief?.type === 'raster' && relief.tiles)
		relief.tiles = relief.tiles.map((url) => url + '?feet');
	return style;
}

type PaintMap = Pick<
	MapLibreMap,
	'getSource' | 'removeLayer' | 'removeSource' | 'addSource' | 'addLayer' | 'setPaintProperty'
>;

export function replaceRelief(map: PaintMap, style: StyleSpecification): void {
	if (map.getSource('relief')) {
		map.removeLayer('relief');
		map.removeSource('relief');
	}
	const i = style.layers.findIndex((layer) => layer.id === 'relief');
	const layer = style.layers[i];
	if (layer && style.sources.relief) {
		map.addSource('relief', style.sources.relief);
		map.addLayer(layer, style.layers[i + 1]?.id);
	}
}
export function repaint(map: PaintMap, style: StyleSpecification): void {
	replaceRelief(map, style);
	for (const layer of style.layers) {
		for (const [name, value] of Object.entries<unknown>(layer.paint ?? {})) {
			if (name.endsWith('-color'))
				map.setPaintProperty(
					layer.id,
					name as Parameters<MapLibreMap['setPaintProperty']>[1],
					value as Parameters<MapLibreMap['setPaintProperty']>[2]
				);
		}
	}
}
