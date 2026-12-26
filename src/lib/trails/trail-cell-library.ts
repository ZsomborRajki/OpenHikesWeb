// TrailCellLibrary.swift and CuratedTrailDecoding+Cells.swift. Measure
// candidates in every readable cell but join ways only for the page.
// On 35 Stuttgart squares (trails-20261225-20), joining all 9,070
// relations took 150 ms in Chromium 160. Joining the nearest 50 took
// 3.3 ms, little enough to stay on the page without a Web Worker.
//
// A known empty square counts towards coverage. A failed one never does.

import { boundedTitle } from '#lib/general/bounded-text.ts';
import {
	boundsOf,
	clips,
	distanceMeters,
	longitudeNear,
	type Bounds,
	type Coordinate
} from '#lib/general/geodesy.ts';
import type { Inflate } from '#lib/tiles/packed-bytes.ts';
import type { SquareSource } from '#lib/tiles/square-source.ts';
import { assemble } from './curated-trail-decoding.ts';
import { trailFacts } from './curated-trail-facts.ts';
import { readTrailCell, type TrailRelation } from './trail-cell-file.ts';
import type { TrailAddress } from './trail-address.ts';
import { MAXIMUM_SPAN_METERS, trailCells, nearbyCells, centerCell } from './trail-cell-grid.ts';

export interface Search {
	readonly boxes: readonly Bounds[];
	readonly center: Coordinate;
	readonly limit: number;
}

interface Candidate {
	readonly relation: TrailRelation;
	readonly box: Bounds;
	readonly coordinate: Coordinate;
	readonly distance: number;
}

export interface CuratedTrail {
	readonly relationId: number;
	readonly name: string;
	readonly box: Bounds;
	readonly coordinate: Coordinate;
	readonly route: readonly Coordinate[];
	readonly facts: ReturnType<typeof trailFacts>;
}

export type Answer =
	| { readonly status: 'whole' | 'partial'; readonly trails: readonly CuratedTrail[] }
	| { readonly status: 'unavailable' };

// A deadline ends transport only. Decode the cells already in hand
// unless the reader has left or superseded the search.
function transportSignal(signal?: AbortSignal, deadline?: AbortSignal): AbortSignal | undefined {
	return deadline && signal ? AbortSignal.any([signal, deadline]) : (deadline ?? signal);
}

function requestFor(search: Search | TrailAddress) {
	return 'boxes' in search
		? { tiles: trailCells(search.boxes), limit: search.limit }
		: { tiles: nearbyCells(search.coordinate), limit: 1 };
}

export async function readTrails(
	search: Search | TrailAddress,
	squares: SquareSource,
	inflate: Inflate,
	signal?: AbortSignal,
	deadline?: AbortSignal
): Promise<Answer> {
	// A hit in the hinted cell stands on its own. Absence needs all
	// nine cells in one batch so a change of archive cannot hide a move.
	const transport = transportSignal(signal, deadline);
	if ('relationId' in search) {
		const outcome = await squares.square('trails', centerCell(search.coordinate), transport);
		if (signal?.aborted === true) return { status: 'unavailable' };
		if (outcome.status === 'found') {
			const cell = await readTrailCell(outcome.file, inflate);
			if (cell.ok) {
				const matches = cell.relations.flatMap((relation) => candidate(relation, search) ?? []);
				const trails = nearest(matches, 1);
				if (trails.length > 0) return { status: 'whole', trails };
			}
		}
	}
	return readBatch(search, squares, inflate, signal, transport);
}

async function readBatch(
	search: Search | TrailAddress,
	squares: SquareSource,
	inflate: Inflate,
	signal?: AbortSignal,
	transport?: AbortSignal
): Promise<Answer> {
	const { tiles, limit } = requestFor(search);
	if (tiles.length === 0) return { status: 'unavailable' };
	const outcomes = await squares.squares('trails', tiles, transport);
	let read = 0;
	const candidates: Candidate[] = [];
	for (const outcome of outcomes) {
		if (signal?.aborted === true) return { status: 'unavailable' };
		if (outcome.status === 'unavailable') continue;
		if (outcome.status === 'found') {
			const cell = await readTrailCell(outcome.file, inflate);
			if (!cell.ok) continue;
			cell.relations.forEach((relation) => {
				const match = candidate(relation, search);
				if (match !== null) candidates.push(match);
			});
		}
		read += 1;
	}
	if (signal?.aborted === true || read === 0) return { status: 'unavailable' };
	return {
		status: read === tiles.length ? 'whole' : 'partial',
		trails: nearest(candidates, limit)
	};
}

function candidate(relation: TrailRelation, search: Search | TrailAddress): Candidate | null {
	if ('relationId' in search) {
		if (search.relationId !== relation.id) return null;
		const location = trailLocation(relation);
		return location && { relation, ...location, distance: 0 };
	}
	if (!relation.ways.some((way) => search.boxes.some((box) => touches(way.points, box))))
		return null;
	const location = trailLocation(relation);
	if (!location) return null;
	return { relation, ...location, distance: distanceMeters(search.center, location.coordinate) };
}

// The name index and a link must find the same route as a map search.
export function trailLocation(relation: TrailRelation) {
	const box = boundsOf(pointsOf(relation));
	if (box === null) return null;
	const { south, west, north, east } = box;
	const corner = { latitude: south, longitude: west };
	const width = distanceMeters(corner, { latitude: south, longitude: east });
	const height = distanceMeters(corner, { latitude: north, longitude: west });
	if (Math.hypot(width, height) > MAXIMUM_SPAN_METERS) return null;
	const span = east - west;
	const middle = longitudeNear(west + (span > 180 ? span - 360 : span) / 2, 0);
	const coordinate = {
		latitude: (south + north) / 2,
		longitude: middle === 180 ? -180 : middle
	};
	return { box, coordinate };
}

function* pointsOf(relation: TrailRelation): Generator<Coordinate> {
	for (const way of relation.ways) yield* way.points;
}

// Any role counts. A way can cross the box between two outside points,
// but a step over the date line does not cross the intervening world.
function touches(points: readonly Coordinate[], box: Bounds): boolean {
	let previous: Coordinate | undefined;
	for (const point of points) {
		const { latitude, longitude } = point;
		if (
			latitude >= box.south &&
			latitude <= box.north &&
			longitude >= box.west &&
			longitude <= box.east
		)
			return true;
		if (previous !== undefined) {
			const step = longitudeNear(longitude, previous.longitude) - previous.longitude;
			const start = longitudeNear(previous.longitude, (box.west + box.east) / 2);
			const from = start === previous.longitude ? previous : { ...previous, longitude: start };
			if (clips(from, step, latitude - previous.latitude, box)) return true;
		}
		previous = point;
	}
	return false;
}

function nearest(candidates: Candidate[], limit: number): CuratedTrail[] {
	const page = new Map<number, CuratedTrail>();
	for (const { relation, box, coordinate } of candidates.sort((a, b) => a.distance - b.distance)) {
		if (page.size >= limit) break;
		const { id, tags } = relation;
		if (page.has(id)) continue;
		const name = boundedTitle(tags.get('name'));
		if (name === null) continue;
		const route = assemble(relation);
		if (route.length > 1)
			page.set(id, {
				relationId: id,
				name,
				box,
				coordinate,
				route,
				facts: trailFacts(tags, route)
			});
	}
	return [...page.values()];
}
