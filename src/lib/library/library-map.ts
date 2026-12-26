import { boundsOf, continuousLongitudes, longitudeNear } from '#lib/general/geodesy.ts';
import { routePieces } from '#lib/hikes/route.ts';
import { NO_INTERACTION, type MapLine } from '#lib/map/map-surface.ts';
import type { MapContent } from '#lib/map/map-content.ts';
import type { Summary } from './hike-library.ts';

export function libraryMap(rows: readonly Summary[], open: (address: string) => void): MapContent {
	const anchor = rows[0]?.outline[0]?.longitude ?? 0;
	const lines: MapLine[] = rows.map(({ address, outline, tint }) => {
		const start = outline[0]?.longitude ?? anchor;
		const offset = longitudeNear(start, anchor) - start;
		const route = continuousLongitudes(outline);
		const pieces = routePieces(
			offset === 0 ? route : route.map((p) => ({ ...p, longitude: p.longitude + offset }))
		);
		return {
			id: address,
			pieces,
			color: tint,
			role: 'route',
			pattern: 'solid',
			pressable: true,
			stretches: []
		};
	});
	function* points() {
		for (const line of lines) for (const piece of line.pieces) yield* piece;
	}
	return {
		lines,
		frame: boundsOf(points()),
		markers: [],
		interaction: {
			...NO_INTERACTION,
			onLinePress: ({ lineId }) => {
				open(lineId);
			}
		}
	};
}

export function sketch(outline: Summary['outline']) {
	const points = continuousLongitudes(outline);
	const bounds = boundsOf(points);
	if (!bounds) return '';
	const { north, south, east, west } = bounds;
	const cosine = Math.cos(((north + south) * Math.PI) / 360);
	const scale = 90 / Math.max(north - south, (east - west) * cosine, 1e-10);
	return points
		.map(({ latitude, longitude, startsSegment }, i) => {
			const x = 50 + (longitude - (west + east) / 2) * cosine * scale;
			const y = 50 + ((north + south) / 2 - latitude) * scale;
			const first = i === 0 || startsSegment;
			const isolated = first && (i === points.length - 1 || points[i + 1]?.startsSegment);
			return (first ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1) + (isolated ? 'h0' : '');
		})
		.join('');
}
