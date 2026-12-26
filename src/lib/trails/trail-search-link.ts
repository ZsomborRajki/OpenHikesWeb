// Publish only the last search, never a later pan. Round outwards to
// thousandths of a degree so the link carries an area, not a GPS fix.
// Search that same rectangle here and on another screen.
import { longitudeNear, LATITUDE_LIMIT } from '#lib/general/geodesy.ts';
import type { MapArea } from '#lib/map/map-surface.ts';
import { readFilters, type TrailFilters } from './trail-filters.ts';
import { trailSearch } from './trail-search.ts';

function outward(value: number) {
	return Math.ceil(value * 1000) / 1000;
}

export function searchArea({ center, bounds }: MapArea): MapArea {
	const shift = longitudeNear(center.longitude, 0) - center.longitude;
	return {
		center: {
			latitude: Math.round(center.latitude * 1000) / 1000,
			longitude: Math.round((center.longitude + shift) * 1000) / 1000
		},
		bounds: {
			south: Math.max(-90, -outward(-bounds.south)),
			north: Math.min(90, outward(bounds.north)),
			west: -outward(-(bounds.west + shift)),
			east: outward(bounds.east + shift)
		}
	};
}

export function searchFragment({ center, bounds }: MapArea, filters: TrailFilters): string {
	const { south, west, north, east } = bounds;
	const fields = new URLSearchParams();
	if (filters.minimum !== null) fields.set('min', String(filters.minimum));
	if (filters.maximum !== null) fields.set('max', String(filters.maximum));
	if (filters.loops) fields.set('loops', '1');
	if (filters.network) fields.set('network', filters.network);
	if (filters.color) fields.set('color', filters.color);
	if (filters.sort !== 'distance') fields.set('sort', filters.sort);
	const rectangle = [south, west, north, east, center.latitude, center.longitude].join(',');
	return '#search=' + rectangle + (fields.size ? '&' + fields.toString() : '');
}

export function withinMap({
	bounds: { south, north, east, west },
	center: { latitude, longitude }
}: MapArea): boolean {
	return (
		south >= -90 &&
		north <= 90 &&
		Math.abs(latitude) <= LATITUDE_LIMIT &&
		Math.abs(longitude) <= 180 &&
		latitude >= south &&
		latitude <= north &&
		longitude >= west &&
		longitude <= east
	);
}

function readArea(raw: string | null): MapArea | null {
	const parts = raw?.split(',');
	if (parts?.length !== 6 || parts.some((value) => !/^-?\d{1,3}(?:\.\d{1,3})?$/.test(value)))
		return null;
	const area = {
		bounds: {
			south: Number(parts[0]),
			west: Number(parts[1]),
			north: Number(parts[2]),
			east: Number(parts[3])
		},
		center: { latitude: Number(parts[4]), longitude: Number(parts[5]) }
	};
	return withinMap(area) && trailSearch(area) ? area : null;
}

export function readSearch(fragment: string) {
	if (!fragment.startsWith('#search=') || fragment.length > 256) return null;
	const params = new URLSearchParams(fragment.slice(1));
	const area = readArea(params.get('search'));
	const filters = readFilters(params);
	if (!area || typeof filters === 'string' || searchFragment(area, filters) !== fragment)
		return null;
	return { area, filters };
}
