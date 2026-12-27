import { boundsOf, continuousLongitudes, type Bounds } from '#lib/general/geodesy.ts';
import { nearbyFrame } from './trail-address.ts';
import type { Place } from './name-search.ts';
import { EMPTY_MAP_CONTENT, type MapContent } from '#lib/map/map-content.ts';
import { NO_INTERACTION, type MapLine } from '#lib/map/map-surface.ts';
import type { CuratedTrail } from './trail-cell-library.ts';
import { trailTint } from './trail-tint.ts';

export function trailMap(
	trails: readonly CuratedTrail[],
	highlight: number | undefined,
	frame: Bounds | null,
	open: (id: number) => void
): MapContent {
	return {
		frame,
		markers: [],
		interaction: {
			...NO_INTERACTION,
			onLinePress: ({ lineId }) => {
				open(Number(lineId));
			}
		},
		lines: trails.map(({ route, relationId }): MapLine => ({
			id: String(relationId),
			pieces: [continuousLongitudes(route)],
			role: highlight === undefined || highlight === relationId ? 'route' : 'alternative',
			color: trailTint(relationId),
			stretches: [],
			pattern: 'solid',
			pressable: true
		}))
	};
}

/** Fit the line to a square, at the same scale along both axes. */
export function sketch(trail: CuratedTrail): string {
	const points = continuousLongitudes(trail.route);
	const box = boundsOf(points);
	if (!box) return '';
	const { north, south, east, west } = box;
	const cosine = Math.cos((trail.coordinate.latitude * Math.PI) / 180);
	const span = Math.max(north - south, (east - west) * cosine, 1e-10);
	return points
		.map(({ latitude, longitude }) => {
			const x = 50 + ((longitude - (west + east) / 2) * cosine * 90) / span;
			const y = 50 + (((south + north) / 2 - latitude) * 90) / span;
			return x.toFixed(1) + ',' + y.toFixed(1);
		})
		.join(' ');
}

export function placeMap(place: Place): MapContent {
	return {
		...EMPTY_MAP_CONTENT,
		frame: nearbyFrame(place),
		view: place,
		markers: [
			{
				id: 'search-place',
				coordinate: place,
				label: place.name,
				role: 'place',
				symbol: null,
				glyph: null,
				draggable: false
			}
		]
	};
}
