// TrailStrokeTracer.swift. Only a matched line needs the place squares.
// What leaves the page for either lookup is a square address alone.
import { EARTH_RADIUS_METERS, longitudeNear, type Coordinate } from '#lib/general/geodesy.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import type { Found, Row } from '#lib/places/place-library.ts';
import { corridorSamples } from '#lib/routing/trail-graph-corridor.ts';
import { regionsCovering, regionBounds } from '#lib/routing/trail-graph-grid.ts';
import type { TrailLegRouter } from '#lib/routing/trail-leg-router.ts';
import { matchStroke, type TracePiece } from '#lib/routing/trail-stroke-matcher.ts';
import { StrokeLine, type TrailStroke } from '#lib/routing/trail-stroke.ts';

interface Sources {
	readonly index: TrailLegRouter['strokeIndex'];
	readonly places: (line: readonly Coordinate[], signal: AbortSignal) => Promise<Found>;
	readonly pause: () => Promise<void> | undefined;
}
export interface Trace {
	readonly pieces: readonly TracePiece[];
	readonly passed: readonly Row[];
	readonly incomplete: boolean;
}

function* corridorPoints({ coordinates, reach }: TrailStroke) {
	yield* coordinates;
	for (const [a, b] of adjacentPairs(coordinates)) yield* corridorSamples(a, b);
	const radians = Math.PI / 180;
	const dy = reach / (EARTH_RADIUS_METERS * radians);
	for (const point of new StrokeLine(coordinates).samples(reach)) {
		const dx = dy / Math.cos(point.latitude * radians);
		for (const north of [-dy, dy])
			for (const east of [-dx, dx]) {
				yield {
					latitude: point.latitude + north,
					longitude: longitudeNear(point.longitude + east, 0)
				};
			}
	}
}

export function strokeCorridor(stroke: TrailStroke) {
	const { regions, isTruncated } = regionsCovering(corridorPoints(stroke));
	const centers = regions.map((region) => {
		const { south, north, east, west } = regionBounds(region);
		return { latitude: (south + north) / 2, longitude: (east + west) / 2 };
	});
	return { centers, isTruncated };
}

export function loose(stroke: TrailStroke, incomplete = false): Trace {
	return { pieces: [{ matched: false, coordinates: stroke.coordinates }], passed: [], incomplete };
}

export async function traceStroke(
	stroke: TrailStroke,
	sources: Sources,
	signal: AbortSignal
): Promise<Trace> {
	try {
		const { centers, isTruncated } = strokeCorridor(stroke);
		const ground = await sources.index(centers, signal);
		if (!ground || signal.aborted) return loose(stroke, true);
		const incomplete = isTruncated || ground.partial;
		const pieces = await matchStroke(stroke, ground.index, sources.pause);
		if (!pieces.some((p) => p.matched)) return loose(stroke, incomplete);
		const line = pieces.flatMap((p, i) => p.coordinates.slice(i ? 1 : 0));
		const passed = await sources.places(line, signal).then(
			(result) => result.rows,
			() => []
		);
		return { pieces, passed, incomplete };
	} catch {
		return loose(stroke, true);
	}
}
