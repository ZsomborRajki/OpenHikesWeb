//
// Which of a file's lines each of its waypoints belongs to, as the iOS
// app's importer shares them out (GPXTrackSplit.swift). A waypoint belongs
// to the line it lies on, within 50 m, the nearer of two; one on none of
// them is dropped. "The line" is the ground it walked: its walked legs, and a
// point with a pause on both sides; never a paused leg.
//
// Measuring every leg of every line for every waypoint is the cost, and a
// file of a few long recordings with thousands of waypoints held the page
// for seconds. So, as the app does, each line is measured only where a
// waypoint could be on it: its box first (`Reach`), then a grid of cells
// about twice the touching distance a side, each holding the pieces of the
// line that cross it (`Grid`). A piece that comes within the touching
// distance of a waypoint has a point in the waypoint's box grown by it, so
// it is filed under one of the cells under that box, and the answer is the
// one measuring every piece gives whenever it is near enough to count.
//
// The cells are degrees of latitude and of longitude unwrapped along the
// line, never meters from an origin. A line whose box spans half a turn or
// more is measured whole, and so is a piece longer than four cells by four:
// a leg of a few hundred meters, which a recording has few of.
//

import {
	continuousLongitudes,
	distanceMeters,
	longitudeNear,
	type Coordinate
} from '#lib/general/geodesy.ts';
import { projectOntoSegment } from '#lib/routing/trail-graph-index.ts';
import type { RoutePoint } from '../route.ts';

/** How far from a line a waypoint may lie and be on it (TrailPlace.swift:381). */
const TOUCHED_OFF_ROUTE_METERS = 50;
/** A little under a degree of latitude's length anywhere, so a margin it yields is a little over the distance. */
const METERS_PER_DEGREE = 110_000;
/** Where the cosine is held, short of the pole it would reach zero at. */
const STEEPEST_LATITUDE = 89;
const HALF_TURN = 180;
/** A grid cell's side: about twice the touching distance, so a waypoint's grown box covers two or three a side. */
const CELL_METERS = 2 * TOUCHED_OFF_ROUTE_METERS;
/** Four cells by four: a piece longer than that is measured for every waypoint the line's box admits. */
const MOST_CELLS_PER_PIECE = 16;
/** The touching distance in degrees of latitude, a little over it anywhere. */
const LATITUDE_MARGIN = TOUCHED_OFF_ROUTE_METERS / METERS_PER_DEGREE;

/**
 * `items` shared out among `routes`: each to the nearest it lies within 50 m
 * of, the first on a tie, or to none; at most `most` to each, in the order
 * the items came (GPXTrackSplit.swift:80-91).
 */
export function sharedOut<Item extends Coordinate>(
	items: readonly Item[],
	routes: readonly (readonly RoutePoint[])[],
	most: number
): Item[][] {
	const shared = routes.map((): Item[] => []);
	if (items.length === 0) return shared;
	const lines = routes.map((route) => ({ reach: reachOf(route), grid: new Grid(route) }));
	for (const item of items) {
		const kept = shared[nearestLine(item, lines)];
		if (kept !== undefined && kept.length < most) kept.push(item);
	}
	return shared;
}

/** Which of `lines` `place` lies on, the nearest of them, the first on a tie, or -1 for none. */
function nearestLine(
	place: Coordinate,
	lines: readonly { readonly reach: (place: Coordinate) => boolean; readonly grid: Grid }[]
): number {
	let nearest = { index: -1, meters: TOUCHED_OFF_ROUTE_METERS };
	for (const [index, { reach, grid }] of lines.entries()) {
		if (!reach(place)) continue;
		const meters = grid.offRouteMeters(place);
		if (meters < nearest.meters || (nearest.index === -1 && meters === nearest.meters)) {
			nearest = { index, meters };
		}
	}
	return nearest.index;
}

/**
 * How far `place` is from the ground `route` walked, measuring every piece
 * of it (GPXTrackSplit.swift:371-411): what the grid's answer is held to.
 */
export function offRouteMeters(place: Coordinate, route: readonly RoutePoint[]): number {
	let nearest = Infinity;
	for (const piece of piecesOf(route)) nearest = Math.min(nearest, metersTo(place, piece, route));
	return nearest;
}

/**
 * Whether a place could lie on `route`: inside its box grown by 50 m, its
 * longitudes taken the short way round so a track across the antimeridian
 * is a narrow box and not the world.
 */
function reachOf(route: readonly RoutePoint[]): (place: Coordinate) => boolean {
	const box = unwrappedBox(continuousLongitudes(route));
	if (box === null) return () => false;
	const { south, west, north, east } = box;
	const longitudeMargin = longitudeMarginNear(Math.max(Math.abs(south), Math.abs(north)));
	return ({ latitude, longitude }) => {
		const near = longitudeNear(longitude, (west + east) / 2);
		return (
			latitude >= south - LATITUDE_MARGIN &&
			latitude <= north + LATITUDE_MARGIN &&
			near >= west - longitudeMargin &&
			near <= east + longitudeMargin
		);
	};
}

/** A stretch of the ground a line walked: a walked leg, or a lone point, whose `start` is its `end`. */
interface Piece {
	readonly start: number;
	readonly end: number;
}

/** A cell of the grid: rows of latitude and columns of unwrapped longitude. */
interface Cells {
	readonly rows: { readonly first: number; readonly last: number };
	readonly columns: { readonly first: number; readonly last: number };
}

/** A line's pieces filed under the cells their boxes cover. */
class Grid {
	readonly #route: readonly RoutePoint[];
	readonly #pieces: readonly Piece[];
	readonly #cells = new Map<string, number[]>();
	readonly #unfiled: number[] = [];
	/** The first point's longitude, which the line is unwrapped from, and the cells' sides in degrees. */
	readonly #origin: number;
	readonly #latitudeStep = CELL_METERS / METERS_PER_DEGREE;
	readonly #longitudeStep: number = 0;
	readonly #isFiled: boolean = false;

	constructor(route: readonly RoutePoint[]) {
		this.#route = route;
		this.#pieces = piecesOf(route);
		this.#origin = route[0]?.longitude ?? 0;
		const unwrapped = continuousLongitudes(route);
		const box = unwrappedBox(unwrapped);
		if (box === null) return;
		const widest = Math.max(Math.abs(box.south), Math.abs(box.north));
		if (box.east - box.west + 2 * longitudeMarginNear(widest) >= HALF_TURN) return;
		this.#longitudeStep = this.#latitudeStep / cosine((box.south + box.north) / 2);
		for (const [position, piece] of this.#pieces.entries()) this.#file(position, piece, unwrapped);
		this.#isFiled = true;
	}

	/**
	 * How far `place` is from the nearest piece measured for it: exactly
	 * `offRouteMeters` whenever that is within the touching distance, and
	 * otherwise further. For a place the line's reach may hold, which puts
	 * its longitude within half a turn of the line's own.
	 */
	offRouteMeters(place: Coordinate): number {
		const box = this.#isFiled ? this.#cellsAround(place) : null;
		if (box === null) return offRouteMeters(place, this.#route);
		let nearest = Infinity;
		const measure = (position: number) => {
			const piece = this.#pieces[position];
			if (piece !== undefined) nearest = Math.min(nearest, metersTo(place, piece, this.#route));
		};
		this.#unfiled.forEach(measure);
		for (let row = box.rows.first; row <= box.rows.last; row++) {
			for (let column = box.columns.first; column <= box.columns.last; column++) {
				this.#cells.get(cellKey(row, column))?.forEach(measure);
			}
		}
		return nearest;
	}

	/** Files the piece at `position` under every cell its box covers, or with the unfiled if that is too many. */
	#file(position: number, { start, end }: Piece, unwrapped: readonly Coordinate[]): void {
		const [from, to] = [unwrapped[start], unwrapped[end]];
		const cells =
			from === undefined || to === undefined
				? null
				: this.#cellsOf(
						Math.min(from.latitude, to.latitude),
						Math.max(from.latitude, to.latitude),
						Math.min(from.longitude, to.longitude),
						Math.max(from.longitude, to.longitude)
					);
		if (cells === null || cellCount(cells) > MOST_CELLS_PER_PIECE) {
			this.#unfiled.push(position);
			return;
		}
		for (let row = cells.rows.first; row <= cells.rows.last; row++) {
			for (let column = cells.columns.first; column <= cells.columns.last; column++) {
				const key = cellKey(row, column);
				const filed = this.#cells.get(key);
				if (filed === undefined) this.#cells.set(key, [position]);
				else filed.push(position);
			}
		}
	}

	/** The cells under `place`'s box grown by the touching distance, at its own latitude. */
	#cellsAround({ latitude, longitude }: Coordinate): Cells | null {
		const near = longitudeNear(longitude, this.#origin);
		const margin = longitudeMarginNear(latitude);
		return this.#cellsOf(
			latitude - LATITUDE_MARGIN,
			latitude + LATITUDE_MARGIN,
			near - margin,
			near + margin
		);
	}

	#cellsOf(south: number, north: number, west: number, east: number): Cells | null {
		const rows = cellRange(south, north, this.#latitudeStep);
		const columns = cellRange(west, east, this.#longitudeStep);
		return rows === null || columns === null ? null : { rows, columns };
	}
}

/**
 * The pieces of `route` measured: each walked leg, and each point with a
 * pause on both sides, or the one side it has: a lone fix the file recorded.
 */
function piecesOf(route: readonly RoutePoint[]): Piece[] {
	const pieces: Piece[] = [];
	for (const [index, point] of route.entries()) {
		const next = route[index + 1];
		const leavesPaused = next === undefined || next.startsSegment === true;
		if (!leavesPaused) pieces.push({ start: index, end: index + 1 });
		const arrivesPaused = index === 0 || point.startsSegment === true;
		if (arrivesPaused && leavesPaused) pieces.push({ start: index, end: index });
	}
	return pieces;
}

/** How far `place` is from `piece` of `route`: from the leg, or from the point when the piece is one. */
function metersTo(place: Coordinate, { start, end }: Piece, route: readonly RoutePoint[]): number {
	const [from, to] = [route[start], route[end]];
	if (from === undefined || to === undefined) return Infinity;
	return start === end
		? distanceMeters(place, to)
		: projectOntoSegment(place, from, to).offRouteMeters;
}

/** The box of `unwrapped`, a line's points with its longitudes unwrapped along it, or `null` for no points. */
function unwrappedBox(
	unwrapped: readonly Coordinate[]
): { south: number; west: number; north: number; east: number } | null {
	if (unwrapped.length === 0) return null;
	let [south, north, west, east] = [Infinity, -Infinity, Infinity, -Infinity];
	for (const { latitude, longitude } of unwrapped) {
		[south, north] = [Math.min(south, latitude), Math.max(north, latitude)];
		[west, east] = [Math.min(west, longitude), Math.max(east, longitude)];
	}
	return { south, west, north, east };
}

/** The touching distance in degrees of longitude, a little over it at every latitude within it of `latitude`. */
function longitudeMarginNear(latitude: number): number {
	return (
		TOUCHED_OFF_ROUTE_METERS / (METERS_PER_DEGREE * cosine(Math.abs(latitude) + LATITUDE_MARGIN))
	);
}

/** The cosine of `latitude`, held short of the pole. */
function cosine(latitude: number): number {
	return Math.cos((Math.min(Math.abs(latitude), STEEPEST_LATITUDE) * Math.PI) / HALF_TURN);
}

/** The cells from the one holding `lower` to the one holding `upper`, or `null` for a value no cell holds. */
function cellRange(
	lower: number,
	upper: number,
	step: number
): { readonly first: number; readonly last: number } | null {
	const [first, last] = [Math.floor(lower / step), Math.floor(upper / step)];
	const isCell = (value: number) => Number.isFinite(value) && Math.abs(value) < 2 ** 31;
	return isCell(first) && isCell(last) && first <= last ? { first, last } : null;
}

function cellCount({ rows, columns }: Cells): number {
	return (rows.last - rows.first + 1) * (columns.last - columns.first + 1);
}

function cellKey(row: number, column: number): string {
	return `${String(row)}:${String(column)}`;
}
