//
// The pins on the OpenHikes map: MapLibre's DOM markers, kept by id
// (`map-pins.ts`), each with a role and a name as on the sketch map.
//
// A stop is a button MapLibre drags: the map does not pan under it, it is
// reported as it starts to move and where it is let go, and it then stands
// where its marker does. An arrow key on a focused stop moves it a few
// pixels through the map's own projection, never out of what the panel
// leaves uncovered (`map-keys.ts`), and on a handle steps it along its line;
// the map does not pan for the key.
//

import {
	AttributionControl,
	LngLatBounds,
	Marker,
	type LngLat,
	type Map as MapLibreMap
} from 'maplibre-gl';
import type { Bounds, Coordinate } from '#lib/general/geodesy.ts';
import {
	archivesIn,
	DEFAULT_ARCHIVES,
	TILE_SERVER,
	type TileArchives
} from '#lib/tiles/tile-manifest.ts';
import type { MapStyle } from '../map-style.ts';
import { mapCredits } from '../style/openhikes-style.ts';
import { nudged } from '../map-keys.ts';
import type { Insets, MapInteraction, MapMarker } from '../map-surface.ts';
import { labelPin, MapPins, moveOnKeys, pinElement } from './map-pins.ts';
import { lngLat } from './maplibre-route-layers.ts';

/**
 * The markers of `map`, each draggable one reported to `interaction()` as it
 * is taken, let go, nudged or stepped, inside what `covered` leaves of the map.
 */
export function mapLibrePins(
	map: MapLibreMap,
	interaction: () => MapInteraction,
	covered: () => Insets
): MapPins<Marker> {
	const pins: MapPins<Marker> = new MapPins<Marker>({
		create: (marker) => {
			const element = pinElement(marker, 'maplibre');
			const pin = new Marker({ element, draggable: marker.draggable })
				.setLngLat(lngLat(marker.coordinate))
				.addTo(map);
			if (marker.draggable) {
				// MapLibre waits for movement before dragstart. Undo may have
				// replaced the drawing between pressing the pin and moving it.
				let down = pins.revision;
				element.addEventListener('pointerdown', () => {
					down = pins.revision;
				});
				pin.on('dragstart', () => {
					if (down !== pins.revision) return;
					pins.held = marker.id;
					interaction().onMarkerTake?.(marker.id);
				});
				pin.on('drag', () => {
					if (pins.held !== marker.id) pins.settle(marker.id);
				});
				pin.on('dragend', () => {
					if (pins.held === marker.id && pins.pinOf(marker.id) === pin) {
						pins.held = null;
						interaction().onMarkerMove?.(marker.id, coordinateOf(pin.getLngLat()));
					}
					pins.settle(marker.id);
				});
				moveOnKeys(element, {
					isHandle: () => pins.markerOf(marker.id)?.role === 'handle',
					nudge: (by) => {
						const { clientWidth: width, clientHeight: height } = map.getContainer();
						const from = map.project(pin.getLngLat());
						const to = nudged(from, by, { width, height }, covered());
						if (to.x !== from.x || to.y !== from.y) {
							interaction().onMarkerMove?.(marker.id, coordinateOf(map.unproject([to.x, to.y])));
						}
					},
					step: (by, isLong) => {
						interaction().onMarkerStep?.(marker.id, by, isLong);
					}
				});
			}
			return pin;
		},
		update: (pin, marker: MapMarker, isHeld) => {
			labelPin(pin.getElement(), marker, 'maplibre');
			if (!isHeld) pin.setLngLat(lngLat(marker.coordinate));
		},
		remove: (pin) => {
			pin.remove();
		},
		elementOf: (pin) => pin.getElement()
	});
	return pins;
}

/** Whether `target` is in a marker: a press there is the marker's, never the map's. */
export function isOnMarker(target: EventTarget | null): boolean {
	return target instanceof Element && target.closest('.maplibregl-marker') !== null;
}

/** `lngLat` as a coordinate, its longitude brought back between -180° and 180°. */
export function coordinateOf(lngLat: LngLat): Coordinate {
	const { lat, lng } = lngLat.wrap();
	return { latitude: lat, longitude: lng };
}

export function crosshairElement(): HTMLElement {
	const crosshair = document.createElement('div');
	crosshair.className = 'maplibre-crosshair';
	crosshair.setAttribute('aria-hidden', 'true');
	return crosshair;
}

export function dotElement(label: string): HTMLElement {
	const dot = document.createElement('div');
	dot.className = 'maplibre-dot';
	dot.setAttribute('role', 'img');
	dot.setAttribute('aria-label', label);
	return dot;
}

export function installCredits(map: MapLibreMap, mode: MapStyle): AttributionControl {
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

export function lngLatBounds({ south, west, north, east }: Bounds): LngLatBounds {
	return new LngLatBounds([west, south], [east, north]);
}

/** The archives the server's manifest names, or the ones the site was built with if it cannot be read. */
export async function readArchives(): Promise<TileArchives> {
	try {
		const response = await fetch(`${TILE_SERVER}/manifest.json`);
		return (response.ok ? archivesIn(await response.json()) : null) ?? DEFAULT_ARCHIVES;
	} catch {
		return DEFAULT_ARCHIVES;
	}
}
