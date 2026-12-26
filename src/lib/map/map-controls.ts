import {
	boundsOf,
	EARTH_RADIUS_METERS,
	LATITUDE_LIMIT,
	type Bounds,
	type Coordinate
} from '#lib/general/geodesy.ts';
import { distanceStep, type Road } from '#lib/general/units.ts';
import type { MapContent } from './map-content.ts';

export interface PositionFix extends Coordinate {
	readonly accuracy: number;
}

export type Locate = () => Promise<PositionFix | 'denied' | 'unavailable'>;

/** The line as it stands now, not the stops or the uncut line the page opened on. */
export function trailBounds(content: MapContent): Bounds | null {
	return boundsOf(trailPoints(content));
}

function* trailPoints({ lines, markers }: MapContent): Generator<Coordinate> {
	for (const line of lines) {
		if (line.role === 'route') for (const piece of line.pieces) yield* piece;
	}
	for (const marker of markers)
		if (marker.role !== 'via' && !marker.action) yield marker.coordinate;
}

/** Frame even a coarse fix with room for its accuracy circle. */
export function locationBounds({ latitude, longitude, accuracy }: PositionFix): Bounds | null {
	if (Math.abs(latitude) > LATITUDE_LIMIT) return null;
	const radius = ((accuracy / EARTH_RADIUS_METERS) * 180) / Math.PI;
	const halfWidth = Math.min(180, radius / Math.cos((latitude * Math.PI) / 180));
	return {
		south: Math.max(-LATITUDE_LIMIT, latitude - radius),
		north: Math.min(LATITUDE_LIMIT, latitude + radius),
		west: longitude - halfWidth,
		east: longitude + halfWidth
	};
}

/** The longest round distance up to a hundred pixels, in steps of 1, 2 and 5. */
export function mapScale(
	metersPerPixel: number,
	road: Road = 'metric'
): { meters: number; pixels: number } {
	const limit = metersPerPixel * 100;
	const meters = distanceStep(limit, road);
	return { meters, pixels: meters / metersPerPixel };
}
