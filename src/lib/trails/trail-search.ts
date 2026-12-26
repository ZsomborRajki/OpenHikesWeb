// CommunityQueryPolicy.swift and CuratedTrailQuery.swift. The radius
// decides how many results fit, but the query sees the exact rectangle.
import { longitudeNear, type Bounds } from '#lib/general/geodesy.ts';
import type { MapArea } from '#lib/map/map-surface.ts';
import type { Search } from './trail-cell-library.ts';

// RouteGeometry.metersPerDegreeLatitude and the app’s two page sizes and ceilings.
const METERS_PER_DEGREE = 111_320;
const MAXIMUM_RADIUS = 100_000;
const WIDE_AFTER = 40_000;

export function trailSearch({ center, bounds }: MapArea): Search | null {
	const { north, south, east, west } = bounds;
	const height = north - south;
	const width = east - west;
	const radius =
		(METERS_PER_DEGREE * Math.max(height, width * Math.cos((center.latitude * Math.PI) / 180))) / 2;
	if (!(
		radius <= MAXIMUM_RADIUS &&
		height > 0 &&
		width > 0 &&
		Math.abs(center.latitude) < 89 &&
		Number.isFinite(center.longitude)
	))
		return null;
	const longitude = longitudeNear(center.longitude, 0);
	const offset = longitude - center.longitude;
	const box = {
		north: Math.min(90, north),
		south: Math.max(-90, south),
		west: west + offset,
		east: east + offset
	};
	return {
		center: { latitude: center.latitude, longitude },
		limit: radius > WIDE_AFTER ? 50 : 25,
		boxes: split(box)
	};
}

function split(box: Bounds): Bounds[] {
	const { west, east } = box;
	if (west < -180)
		return [
			{ ...box, west: west + 360, east: 180 },
			{ ...box, west: -180 }
		];
	if (east > 180)
		return [
			{ ...box, east: 180 },
			{ ...box, west: -180, east: east - 360 }
		];
	return [box];
}

// Ignore rounding when a zoom is undone.
export function sameArea(a: MapArea, b: MapArea): boolean {
	const shift = longitudeNear(a.center.longitude, b.center.longitude) - a.center.longitude;
	return (
		Math.max(
			Math.abs(a.bounds.south - b.bounds.south),
			Math.abs(a.bounds.north - b.bounds.north),
			Math.abs(a.bounds.east + shift - b.bounds.east),
			Math.abs(a.bounds.west + shift - b.bounds.west)
		) < 1e-8
	);
}
