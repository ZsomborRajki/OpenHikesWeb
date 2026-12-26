import {
	AttributionControl,
	Map as MapLibreMap,
	type LngLatBounds,
	type StyleSpecification
} from 'maplibre-gl';
import { MAXIMUM_ZOOM, MAP_FOCUS_ID } from '../map-surface.ts';
import { MAP_ATTRIBUTION } from '../style/openhikes-style.ts';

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
			bounds,
			pixelRatio: Math.min(ratio, MAXIMUM_PIXEL_RATIO),
			maxZoom: MAXIMUM_ZOOM,
			attributionControl: false,
			dragRotate: false,
			pitchWithRotate: false,
			touchPitch: false
		});
	} catch (error) {
		container.replaceChildren();
		throw error;
	}
	// The visible rectangle has north at the top, even with Shift and an arrow.
	map.keyboard.disableRotation();
	map.touchZoomRotate.disableRotation();
	// The top right is bare map in either layout; the bottom is under the sheet on a phone.
	// Reserve the full credit before any source tiles arrive. Otherwise the
	// uncovered center shifts after opening an addressed camera.
	const credits = new AttributionControl({ compact: true, customAttribution: MAP_ATTRIBUTION });
	map.addControl(credits, 'top-right');
	map.getCanvas().id = MAP_FOCUS_ID;
	return map;
}

export function styleLoaded(map: MapLibreMap): Promise<void> {
	return new Promise((resolve) => {
		if (map.isStyleLoaded() === true) resolve();
		else map.once('style.load', () => resolve());
	});
}
