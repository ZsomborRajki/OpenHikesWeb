import { boundsOf, continuousLongitudes, type Bounds } from '#lib/general/geodesy.ts';
import type { MapContent } from '#lib/map/map-content.ts';
import { NO_INTERACTION, type MapLine } from '#lib/map/map-surface.ts';
import type { CuratedTrail } from './trail-cell-library.ts';

export function trailMap(
	trails: readonly CuratedTrail[],
	highlight: number | undefined,
	frame: Bounds | null,
	open: ((id: number) => void) | null
): MapContent {
	return {
		frame,
		markers: [],
		preview: open === null ? boundsOf(continuousLongitudes(trails[0]?.route ?? [])) : null,
		interaction:
			open === null
				? NO_INTERACTION
				: {
						...NO_INTERACTION,
						onLinePress: ({ lineId }) => {
							open(Number(lineId));
						}
					},
		lines: trails.map(({ route, relationId }): MapLine => ({
			id: String(relationId),
			pieces: [continuousLongitudes(route)],
			role: highlight === undefined || highlight === relationId ? 'route' : 'alternative',
			color: null,
			stretches: [],
			pattern: 'solid',
			emphasized: open !== null && highlight === relationId,
			pressable: open !== null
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
