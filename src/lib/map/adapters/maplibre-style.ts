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
	reliefProtocol: string
): StyleSpecification {
	return openHikesStyle({
		tileServer: TILE_SERVER,
		archives,
		mode,
		reliefProtocol,
		language
	}) as unknown as StyleSpecification;
}

type PaintMap = Pick<
	MapLibreMap,
	'getSource' | 'removeLayer' | 'removeSource' | 'addSource' | 'addLayer' | 'setPaintProperty'
>;

export function repaint(map: PaintMap, style: StyleSpecification): void {
	if (map.getSource('relief')) {
		map.removeLayer('relief');
		map.removeSource('relief');
	}
	for (const [i, layer] of style.layers.entries()) {
		if (layer.id === 'relief' && style.sources.relief) {
			map.addSource('relief', style.sources.relief);
			map.addLayer(layer, style.layers[i + 1]?.id);
		}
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
