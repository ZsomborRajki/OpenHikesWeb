import { Map as MapLibreMap, type LngLatBounds, type StyleSpecification } from 'maplibre-gl';
import { MapCredits } from './maplibre-language.ts';
import { MAXIMUM_ZOOM, MAP_FOCUS_ID } from '../map-surface.ts';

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
	map.getCanvas().id = MAP_FOCUS_ID;
	// Reserve the full credit before any source tiles arrive. Otherwise the
	// uncovered center shifts after opening an addressed camera.
	const credits = new MapCredits();
	map.addControl(credits, 'top-right');
	return { map, credits };
}

export function styleLoaded(map: MapLibreMap): Promise<void> {
	return new Promise((resolve) => {
		if (map.isStyleLoaded() === true) resolve();
		else map.once('style.load', () => resolve());
	});
}
