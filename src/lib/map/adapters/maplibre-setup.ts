import {
	AttributionControl,
	Map as MapLibreMap,
	type LngLatBounds,
	type StyleSpecification
} from 'maplibre-gl';
import { CARTO_SERVER } from '#lib/tiles/tile-manifest.ts';
import { MAXIMUM_ZOOM, MAP_FOCUS_ID } from '../map-surface.ts';
import type { MapStyle } from '../map-style.ts';
import { mapCredits } from '../style/openhikes-style.ts';

/** A phone's third pixel costs a third more tiles to draw, and nobody sees it on a map. */
const MAXIMUM_PIXEL_RATIO = 2;

export function openMap(
	container: HTMLElement,
	bounds: LngLatBounds,
	style: StyleSpecification,
	ratio: number
) {
	let map: MapLibreMap;
	try {
		map = new MapLibreMap({
			container,
			style,
			// The Standard layer requires a Referer. Send only the origin,
			// even on a hike link. The site's no-referrer default holds elsewhere.
			transformRequest: (url) =>
				url.startsWith(CARTO_SERVER + '/') ? { url, referrerPolicy: 'strict-origin' } : { url },
			bounds,
			pixelRatio: Math.min(ratio, MAXIMUM_PIXEL_RATIO),
			maxZoom: MAXIMUM_ZOOM,
			// Each offscreen 512 px RGBA relief tile costs ~1.33 MiB with mipmaps.
			maxTileCacheSize: 48,
			attributionControl: false,
			dragRotate: false,
			maxPitch: 55,
			touchPitch: false
		});
	} catch (error) {
		container.replaceChildren();
		throw error;
	}
	// Only the 3D terrain camera turns or tilts.
	map.keyboard.disableRotation();
	map.touchZoomRotate.disableRotation();

	map.getCanvas().id = MAP_FOCUS_ID;
	return map;
}

export function installCredits(map: MapLibreMap, mode: MapStyle) {
	const control = new AttributionControl({ compact: false, customAttribution: mapCredits(mode) });
	map.addControl(control, 'top-right');
	return control;
}

export function styleLoaded(map: MapLibreMap): Promise<void> {
	return new Promise((resolve) => {
		if (map.isStyleLoaded() === true) resolve();
		else map.once('style.load', () => resolve());
	});
}
