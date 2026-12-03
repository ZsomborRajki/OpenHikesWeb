//
// The pins on the OpenHikes map: MapLibre's DOM markers, kept by id
// (`map-pins.ts`), each with a role and a name as on the sketch map.
//
// A stop is a button MapLibre drags: the map does not pan under it, and it
// is reported once, where it is let go. An arrow key on a focused stop moves
// it a few pixels through the map's own projection, and the map does not
// pan for the key.
//

import { Marker, type LngLat, type Map as MapLibreMap } from 'maplibre-gl';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { movedBy } from '../map-keys.ts';
import type { MapMarker } from '../map-surface.ts';
import { labelPin, MapPins, nudgeOnKeys, pinElement } from './map-pins.ts';
import { lngLat } from './maplibre-route-layers.ts';

/** The markers of `map`, each draggable one reported through `onMove` once it is let go or nudged. */
export function mapLibrePins(
	map: MapLibreMap,
	onMove: (markerId: string, to: Coordinate) => void
): MapPins<Marker> {
	const pins: MapPins<Marker> = new MapPins<Marker>({
		create: (marker) => {
			const element = pinElement(marker, 'maplibre');
			const pin = new Marker({ element, draggable: marker.draggable })
				.setLngLat(lngLat(marker.coordinate))
				.addTo(map);
			if (marker.draggable) {
				pin.on('dragstart', () => {
					pins.held = marker.id;
				});
				pin.on('dragend', () => {
					pins.held = null;
					onMove(marker.id, coordinateOf(pin.getLngLat()));
				});
				nudgeOnKeys(element, (by) => {
					const at = movedBy(map.project(pin.getLngLat()), by);
					onMove(marker.id, coordinateOf(map.unproject([at.x, at.y])));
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
