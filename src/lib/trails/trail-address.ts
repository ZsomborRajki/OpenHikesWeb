// The archive has no lookup by id. Keep the middle of the relation
// alongside it in the fragment, precise enough to find its cell again.
import { LATITUDE_LIMIT, type Coordinate, type Bounds } from '#lib/general/geodesy.ts';

export interface TrailAddress {
	readonly relationId: number;
	readonly coordinate: Coordinate;
}

export function trailFragment({ relationId, coordinate }: TrailAddress): string {
	return (
		'#' +
		String(relationId) +
		'@' +
		coordinate.latitude.toFixed(6) +
		',' +
		coordinate.longitude.toFixed(6)
	);
}

export function readTrailAddress(fragment: string): TrailAddress | null {
	const match = /^#([1-9]\d{0,15})@(-?\d{1,2}(?:\.\d{1,7})?),(-?\d{1,3}(?:\.\d{1,7})?)$/.exec(
		fragment
	);
	if (!match) return null;
	const relationId = Number(match[1]);
	const latitude = Number(match[2]);
	const longitude = Number(match[3]);
	if (!Number.isSafeInteger(relationId) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180)
		return null;
	return { relationId, coordinate: { latitude, longitude } };
}

// With no list to return to, start the map around the trail's last
// known middle. Even a vanished route leaves a place to explore.
export function nearbyFrame({ coordinate: { latitude, longitude } }: TrailAddress): Bounds {
	const middle = Math.max(-LATITUDE_LIMIT + 0.08, Math.min(LATITUDE_LIMIT - 0.08, latitude));
	return {
		south: middle - 0.08,
		north: middle + 0.08,
		west: longitude - 0.1,
		east: longitude + 0.1
	};
}
