import { exposedArea, groundHit } from '../terrain/ground.ts';
import type { MapLine } from '../map-surface.ts';
import { LngLat, type Map as MapLibreMap } from 'maplibre-gl';
import { distanceMeters, longitudeNear } from '#lib/general/geodesy.ts';
import type { Insets, MapArea, MapCamera } from '../map-surface.ts';
import type { ScreenPoint } from '../line-hit.ts';
import { coordinateOf } from './maplibre-pins.ts';
export function areaAt(map: MapLibreMap, covered: Insets, at: ScreenPoint): MapArea {
	const { clientWidth, clientHeight } = map.getContainer();
	const { left, top, right, bottom } = covered;
	return exposedArea(
		at,
		{ x: left, y: top },
		{ x: clientWidth - right, y: clientHeight - bottom },
		({ x, y }) => {
			const { lat, lng } = map.unproject([x, y]);
			return { latitude: lat, longitude: lng };
		}
	);
}
export function lineOnGround(map: MapLibreMap, lines: readonly MapLine[], point: ScreenPoint) {
	return groundHit(
		lines,
		point,
		({ x, y }) => coordinateOf(map.unproject([x, y])),
		({ longitude, latitude }) => map.project([longitude, latitude])
	);
}
export function anchor(
	map: MapLibreMap,
	anchorLocation: LngLat,
	{ x, y }: ScreenPoint,
	zoom: number
) {
	const { clientWidth, clientHeight } = map.getContainer();
	if (x === clientWidth / 2 && y === clientHeight / 2) {
		map.jumpTo({ center: anchorLocation, zoom });
		return;
	}
	// A jump can also change the elevation of the camera's new center.
	// Correct that secondary displacement using the updated projection.
	// Halve each correction after the first to avoid bouncing between
	// two elevations on a steep face. A zoom on an Alpine slope took
	// seven passes. Stop early at half a pixel and bound the work even
	// when there is no solution behind a ridge.
	for (let pass = 0; pass < 12; pass++) {
		const options = map.calculateAnchoredCameraOptions({
			anchorLocation,
			anchorScreenPoint: [x, y],
			zoom
		});
		if (pass >= 2 && options.center) {
			const current = map.getCenter();
			const next = LngLat.convert(options.center);
			options.center = [
				(current.lng + longitudeNear(next.lng, current.lng)) / 2,
				(current.lat + next.lat) / 2
			];
		}
		map.jumpTo(options);
		if (!map.getTerrain()) break;
		const actual = map.project(anchorLocation);
		if (Math.hypot(actual.x - x, actual.y - y) < 0.5) break;
	}
}
export function cameraAt(map: MapLibreMap, at: ScreenPoint): MapCamera {
	const { x, y } = at;
	const center = map.unproject([x, y]);
	return {
		metersPerPixel: distanceMeters(coordinateOf(center), coordinateOf(map.unproject([x + 1, y]))),
		project: ({ longitude, latitude }) =>
			map.project([longitudeNear(longitude, center.lng), latitude])
	};
}
