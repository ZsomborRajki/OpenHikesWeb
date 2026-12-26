// TrailCellLibrary.swift and CuratedTrailDecoding+Cells.swift. Join the
// readable routes one cell at a time so the member ways can be released
// before decoding the next. A length or loop filter needs every line.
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
import { readTrailCell, type TrailRelation, type Pause } from './trail-cell-file.ts';
import type { TrailAddress } from './trail-address.ts';
import { MAXIMUM_SPAN_METERS, trailCells, nearbyCells, centerCell } from './trail-cell-grid.ts';

export interface Search {
	readonly boxes: readonly Bounds[];
	readonly center: Coordinate;
}

export interface CuratedTrail {
	readonly relationId: number;
	readonly name: string;
	readonly box: Bounds;
	readonly coordinate: Coordinate;
	readonly lengthMeters: number;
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

export async function readTrails(
	search: Search | TrailAddress,
	squares: SquareSource,
	inflate: Inflate,
	signal?: AbortSignal,
	options: { deadline?: AbortSignal; pause?: Pause } = {}
): Promise<Answer> {
	// A hit in the hinted cell stands on its own. Absence needs all
	// nine cells in one batch so a change of archive cannot hide a move.
	const transport = transportSignal(signal, options.deadline);
	if ('relationId' in search) {
		const outcome = await squares.square('trails', centerCell(search.coordinate), transport);
		if (signal?.aborted === true) return { status: 'unavailable' };
		if (outcome.status === 'found') {
			const cell = await readTrailCell(outcome.file, inflate);
			if (cell.ok) {
				const found = new Map<number, CuratedTrail>();
				await collect(cell.relations, search, found);
				const trails = [...found.values()];
				if (trails.length > 0) return { status: 'whole', trails };
			}
		}
	}
	return readBatch(search, squares, inflate, { signal, transport, pause: options.pause });
}

function tilesFor(search: Search | TrailAddress) {
	return 'boxes' in search ? trailCells(search.boxes) : nearbyCells(search.coordinate);
}

async function readBatch(
	search: Search | TrailAddress,
	squares: SquareSource,
	inflate: Inflate,
	{
		signal,
		transport,
		pause
	}: {
		signal: AbortSignal | undefined;
		transport: AbortSignal | undefined;
		pause: Pause | undefined;
	}
): Promise<Answer> {
	const tiles = tilesFor(search);
	if (tiles.length === 0) return { status: 'unavailable' };
	const outcomes = await squares.squares('trails', tiles, transport);
	let read = 0;
	const found = new Map<number, CuratedTrail>();
	for (const outcome of outcomes) {
		if (signal?.aborted === true) return { status: 'unavailable' };
		if (outcome.status === 'unavailable') continue;
		if (outcome.status === 'found') {
			const cell = await readTrailCell(outcome.file, inflate, pause);
			if (!cell.ok) continue;
			await collect(cell.relations, search, found, pause);
		}
		read += 1;
	}
	if (signal?.aborted === true || read === 0) return { status: 'unavailable' };
	return {
		status: read === tiles.length ? 'whole' : 'partial',
		trails: [...found.values()]
	};
}

function matches(relation: TrailRelation, search: Search | TrailAddress): boolean {
	if ('relationId' in search) return search.relationId === relation.id;
	return relation.ways.some((way) => search.boxes.some((box) => touches(way.points, box)));
}

async function collect(
	relations: readonly TrailRelation[],
	search: Search | TrailAddress,
	found: Map<number, CuratedTrail>,
	pause?: Pause
): Promise<void> {
	for (const relation of relations) {
		const turn = pause?.();
		if (turn) await turn;
		const { id, tags } = relation;
		if (found.has(id) || !matches(relation, search)) continue;
		const name = boundedTitle(tags.get('name'));
		if (!name) continue;
		const location = trailLocation(relation);
		if (!location) continue;
		const line = assemble(relation);
		if (!line) continue;
		const trail = {
			relationId: id,
			name,
			...location,
			...line,
			facts: trailFacts(tags, line.route)
		};
		found.set(id, 'boxes' in search ? compact(trail) : trail);
	}
}

// A large search can contain millions of positions. Keep the two doubles
// per point, and expand them into objects only for the visible page.
function compact({ route, ...summary }: CuratedTrail): CuratedTrail {
	const points = new Float64Array(route.length * 2);
	route.forEach(({ latitude, longitude }, i) => {
		points[2 * i] = latitude;
		points[2 * i + 1] = longitude;
	});
	return {
		...summary,
		get route() {
			const line: Coordinate[] = [];
			for (let i = 0; i < points.length; i += 2)
				line.push({ latitude: points[i] ?? 0, longitude: points[i + 1] ?? 0 });
			return line;
		}
	};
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
