// The map can move without changing the last search. Keep the two
// independent, including when a link opens on a different size screen.
import { isRepresentable, longitudeNear } from '#lib/general/geodesy.ts';
import { MAXIMUM_ZOOM, type MapArea, type MapPosition } from '#lib/map/map-surface.ts';
import { readSearch } from './trail-search-link.ts';

function encode({ center, zoom }: MapPosition) {
	return [center.latitude.toFixed(3), center.longitude.toFixed(3), zoom.toFixed(2)].join(',');
}

export function listFragment(search: string, area: MapArea | undefined) {
	if (area?.zoom === undefined || !Number.isFinite(area.zoom)) return search;
	const center = { ...area.center, longitude: longitudeNear(area.center.longitude, 0) };
	if (!isRepresentable(center)) return search;
	return (
		(search ? search + '&' : '#') +
		'map=' +
		encode({ center, zoom: Math.min(MAXIMUM_ZOOM, Math.max(0, area.zoom)) })
	);
}

export function readList(hash: string) {
	const match = /(?:^#|&)map=(-?\d{1,2}\.\d{3}),(-?\d{1,3}\.\d{3}),(\d{1,2}\.\d{2})$/.exec(hash);
	const search = match ? hash.slice(0, match.index) : hash;
	const shared = readSearch(search);
	if ((search && !shared) || hash.startsWith('&')) return null;
	if (!match) return { shared, position: undefined };
	const position = {
		center: { latitude: Number(match[1]), longitude: Number(match[2]) },
		zoom: Number(match[3])
	};
	if (!isRepresentable(position.center) || position.zoom > MAXIMUM_ZOOM) return null;
	return { shared, position };
}
