//
// The regions the trail graph is read in, as the iOS app keeps them: a region
// is a slippy-map tile of zoom 12, a few kilometres across, and the routing
// archive holds one square for each (OverpassTrailGraphProvider.swift:706-721,
// RoutingGraphArchive.swift). A square holds every way whose box touches its
// region, whole, so a way is read into a region only if one of its steps
// crosses it (TrailGraphSquareLibrary.swift:373-470).
//

import type { Bounds, Coordinate } from '#lib/general/geodesy.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';

/** The zoom of a region's tile (TrailGraphSquareGrid.swift:103). */
const REGION_ZOOM = 12;
const TILES_PER_SIDE = 2 ** REGION_ZOOM;
/** The latitude the slippy map stops at (Mercator.swift:29). */
const LATITUDE_LIMIT = 85.0511287798066;
/**
 * The most regions one line reads (OverpassTrailGraphProvider.swift:63): far
 * more than a day's walk crosses, and a bound on what a corrupt or
 * round-the-world line asks for. Ground past them reads as no trail.
 */
const MAXIMUM_REGIONS = 24;

const HALF_TURN = 180;
const FULL_TURN = 360;

/** One region of the graph: a slippy-map tile of zoom 12, and the square that holds it. */
export type TrailGraphRegion = SquareTile;

/** Whether a point is on the slippy map at all (Mercator.swift:120-122). */
export function isRepresentable({ latitude, longitude }: Coordinate): boolean {
	return Math.abs(latitude) <= LATITUDE_LIMIT && Math.abs(longitude) <= HALF_TURN;
}

/** The region `coordinate` lies in, or `null` for a point off the slippy map. */
export function regionOf(coordinate: Coordinate): TrailGraphRegion | null {
	if (!isRepresentable(coordinate)) return null;
	const column = Math.floor(((coordinate.longitude + HALF_TURN) / FULL_TURN) * TILES_PER_SIDE);
	const row = Math.floor(unitY(coordinate.latitude) * TILES_PER_SIDE);
	return {
		zoom: REGION_ZOOM,
		x: ((column % TILES_PER_SIDE) + TILES_PER_SIDE) % TILES_PER_SIDE,
		y: Math.min(Math.max(row, 0), TILES_PER_SIDE - 1)
	};
}

/** The regions a line lies in, as many as are read. */
export interface RegionCover {
	/**
	 * Each once, in the order the line first reaches them, and no more than
	 * the first 24: the start of a long line rather than a sample of it
	 * (OverpassTrailGraphProvider.swift:119-133).
	 */
	readonly regions: TrailGraphRegion[];
	/** Whether the line goes on into a region past them, whose ground is not read. */
	readonly isTruncated: boolean;
}

/** The regions `coordinates` lie in. */
export function regionsCovering(coordinates: Iterable<Coordinate>): RegionCover {
	const regions = new Map<number, TrailGraphRegion>();
	for (const coordinate of coordinates) {
		const region = regionOf(coordinate);
		if (region === null) continue;
		const key = region.y * TILES_PER_SIDE + region.x;
		if (regions.size === MAXIMUM_REGIONS && !regions.has(key)) {
			return { regions: [...regions.values()], isTruncated: true };
		}
		regions.set(key, region);
	}
	return { regions: [...regions.values()], isTruncated: false };
}

/** The box of a region, in degrees: its edges are the tile's (TrailGraphSquareLibrary.swift:373-380). */
export function regionBounds({ x, y }: TrailGraphRegion): Bounds {
	return {
		south: latitudeOfRow(y + 1),
		west: (x / TILES_PER_SIDE) * FULL_TURN - HALF_TURN,
		north: latitudeOfRow(y),
		east: ((x + 1) / TILES_PER_SIDE) * FULL_TURN - HALF_TURN
	};
}

/**
 * Whether the step from `start` to `end` touches `bounds`, edges included,
 * on the plane of longitude and latitude. A step of more than half a turn of
 * longitude is read the short way, across the antimeridian, as the app reads
 * and files it (TrailGraphSquareGrid.swift:243-248): it runs on past ±180°
 * from either end, so a region on its start's side meets it running on from
 * the start, and one on its end's side running back from the end.
 */
export function stepTouches(start: Coordinate, end: Coordinate, bounds: Bounds): boolean {
	const deltaY = end.latitude - start.latitude;
	const step = end.longitude - start.longitude;
	const turn = step > HALF_TURN ? -FULL_TURN : step < -HALF_TURN ? FULL_TURN : 0;
	const deltaX = step + turn;
	if (turn === 0) return clips(start, deltaX, deltaY, bounds);
	return clips(start, deltaX, deltaY, bounds) || clips(end, -deltaX, -deltaY, bounds);
}

/**
 * Liang–Barsky (SquareStepClip.swift): the part of the step inside each side
 * of the box is narrowed in turn, and the answer is no as soon as none is
 * left. A step along an edge, or through a corner only, touches the box.
 */
function clips(start: Coordinate, deltaX: number, deltaY: number, bounds: Bounds): boolean {
	const sides = [
		[-deltaX, start.longitude - bounds.west],
		[deltaX, bounds.east - start.longitude],
		[-deltaY, start.latitude - bounds.south],
		[deltaY, bounds.north - start.latitude]
	] as const;
	let entering = 0;
	let leaving = 1;
	for (const [direction, room] of sides) {
		if (direction === 0) {
			// Running along this side: inside it all the way, or outside it all the way.
			if (room < 0) return false;
			continue;
		}
		const crossing = room / direction;
		if (direction < 0) entering = Math.max(entering, crossing);
		else leaving = Math.min(leaving, crossing);
		if (entering > leaving) return false;
	}
	return true;
}

// The two below are the app's arithmetic in the app's order, so a node on a
// region's edge falls on the same side of it.

/** Latitude down the slippy map, from 0 at its north edge to 1 at its south (Mercator.swift:79-96). */
function unitY(latitude: number): number {
	const clamped = Math.min(Math.max(latitude, -LATITUDE_LIMIT), LATITUDE_LIMIT);
	const sine = Math.sin((clamped * Math.PI) / HALF_TURN);
	const y = 0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI);
	return Math.min(Math.max(y, 0), 1);
}

/** The latitude of a row's north edge (Mercator.swift:103-107). */
function latitudeOfRow(row: number): number {
	const mercatorY = Math.PI - 2 * Math.PI * (row / TILES_PER_SIDE);
	return (HALF_TURN / Math.PI) * Math.atan(Math.sinh(mercatorY));
}
