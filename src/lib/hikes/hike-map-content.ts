import type { Catalog } from '#lib/general/catalog.ts';
import {
	boundsOf,
	continuousLongitudes,
	distanceMeters,
	longitudeNear,
	type Coordinate
} from '#lib/general/geodesy.ts';
import type { MapContent } from '#lib/map/map-content.ts';
import { NO_INTERACTION, type MapMarker, type ShadedStretch } from '#lib/map/map-surface.ts';
import { routePieces, type RoutePoint } from './route.ts';
import type { SharedHike, SharedPlace } from './share-document.ts';

/** Closer than this, a start and a finish are one place: a loop. */
const LOOP_METERS = 50;

/**
 * The map behind a shared hike: its line in the hiker's color, with
 * `stretches` drawn over it in the colors they are shaded, a pin where it
 * starts and where it finishes, and one on each of its places. The frame
 * takes in all of them.
 *
 * Drawn with continuous longitudes, as the elevation profile is: a hike
 * across the antimeridian is framed and drawn over it, the short way, with
 * each place beside the line rather than a world away. `shadedRuns` lays the
 * stretches on the same longitudes.
 *
 * A shared hike is to be looked at: nothing on it can be pressed or moved.
 */
export function hikeMapContent(
	t: Catalog,
	hike: Pick<SharedHike, 'route' | 'places'> & { readonly tint: string | null },
	stretches: readonly ShadedStretch[]
): MapContent {
	const route = continuousLongitudes(hike.route);
	const places = besideRoute(hike.places, route);
	return {
		lines: [
			{
				id: 'hike',
				pieces: routePieces(route),
				color: hike.tint,
				role: 'route',
				pattern: 'solid',
				stretches,
				pressable: false
			}
		],
		markers: [...endMarkers(t, route), ...placeMarkers(places)],
		frame: boundsOf([...route, ...places]),
		interaction: NO_INTERACTION
	};
}

/** `places`, each moved by whole turns of longitude to the side of the world `route` is on. */
function besideRoute(places: readonly SharedPlace[], route: readonly Coordinate[]): SharedPlace[] {
	const bounds = boundsOf(route);
	if (bounds === null) return [...places];
	const middle = (bounds.west + bounds.east) / 2;
	return places.map((place) => ({ ...place, longitude: longitudeNear(place.longitude, middle) }));
}

function endMarkers(t: Catalog, route: readonly RoutePoint[]): MapMarker[] {
	const start = route.at(0);
	const finish = route.at(-1);
	// A shared hike has two points at least: the document's reader holds it to that.
	if (start === undefined || finish === undefined) return [];
	const marker = (role: 'start' | 'finish', label: string, at: typeof start): MapMarker => ({
		id: role,
		coordinate: { latitude: at.latitude, longitude: at.longitude },
		role,
		label,
		symbol: null,
		glyph: null,
		draggable: false
	});
	if (distanceMeters(start, finish) < LOOP_METERS)
		return [marker('start', t.startAndFinish, start)];
	return [marker('start', t.start, start), marker('finish', t.finish, finish)];
}

function placeMarkers(places: readonly SharedPlace[]): MapMarker[] {
	return places.map((place, index) => ({
		id: `place-${String(index)}`,
		coordinate: { latitude: place.latitude, longitude: place.longitude },
		role: 'place',
		label: place.name,
		symbol: place.kind,
		glyph: null,
		draggable: false
	}));
}
