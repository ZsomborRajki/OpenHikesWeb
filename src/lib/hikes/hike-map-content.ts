import { boundsOf, distanceMeters } from '#lib/general/geodesy.ts';
import type { MapContent } from '#lib/map/map-content.ts';
import type { MapMarker } from '#lib/map/map-surface.ts';
import { routePieces } from './route.ts';
import type { SharedHike } from './share-document.ts';

/** Closer than this, a start and a finish are one place: a loop. */
const LOOP_METERS = 50;

/**
 * The map behind a shared hike: its line in the hiker's color, a pin where
 * it starts and where it finishes, and one on each of its places. The frame
 * takes in all of them.
 */
export function hikeMapContent(hike: SharedHike): MapContent {
	return {
		lines: [{ id: 'hike', pieces: routePieces(hike.route), color: hike.tint }],
		markers: [...endMarkers(hike), ...placeMarkers(hike)],
		frame: boundsOf([...hike.route, ...hike.places])
	};
}

function endMarkers(hike: SharedHike): MapMarker[] {
	const start = hike.route.at(0);
	const finish = hike.route.at(-1);
	// A shared hike has two points at least: the document's reader holds it to that.
	if (start === undefined || finish === undefined) return [];
	const marker = (role: 'start' | 'finish', label: string, at: typeof start): MapMarker => ({
		id: role,
		coordinate: { latitude: at.latitude, longitude: at.longitude },
		role,
		label,
		symbol: null
	});
	if (distanceMeters(start, finish) < LOOP_METERS)
		return [marker('start', 'Start and finish', start)];
	return [marker('start', 'Start', start), marker('finish', 'Finish', finish)];
}

function placeMarkers(hike: SharedHike): MapMarker[] {
	return hike.places.map((place, index) => ({
		id: `place-${String(index)}`,
		coordinate: { latitude: place.latitude, longitude: place.longitude },
		role: 'place',
		label: place.name,
		symbol: place.kind
	}));
}
