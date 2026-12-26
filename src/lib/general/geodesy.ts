import { adjacentPairs } from './sequences.ts';

/** A point on the ground, in degrees. */
export interface Coordinate {
	readonly latitude: number;
	readonly longitude: number;
}

/** The smallest box around a set of points, in degrees. */
export interface Bounds {
	readonly south: number;
	readonly west: number;
	readonly north: number;
	readonly east: number;
}

/**
 * The mean Earth radius the iOS app measures with, so a trail is the same
 * length on both.
 */
export const EARTH_RADIUS_METERS = 6_371_008.8;

/** The latitude the slippy map stops at (Mercator.swift:29). */
export const LATITUDE_LIMIT = 85.0511287798066;
/** How far apart a line's two ends may be for it to have come back (RouteShape.swift:102). */
export const CLOSING_TOLERANCE_METERS = 150;

/** Whether a point is on the slippy map at all (Mercator.swift:120-122). */
export function isRepresentable({ latitude, longitude }: Coordinate): boolean {
	return Math.abs(latitude) <= LATITUDE_LIMIT && Math.abs(longitude) <= 180;
}

/**
 * Liang–Barsky (SquareStepClip.swift): the part of the step inside each side
 * of the box is narrowed in turn, and the answer is no as soon as none is
 * left. A step along an edge, or through a corner only, touches the box.
 */
export function clips(start: Coordinate, deltaX: number, deltaY: number, bounds: Bounds): boolean {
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

const RADIANS_PER_DEGREE = Math.PI / 180;

/** Great-circle distance between two points, by the haversine formula. */
export function distanceMeters(from: Coordinate, to: Coordinate): number {
	const fromLatitude = from.latitude * RADIANS_PER_DEGREE;
	const toLatitude = to.latitude * RADIANS_PER_DEGREE;
	const latitudeDelta = (to.latitude - from.latitude) * RADIANS_PER_DEGREE;
	const longitudeDelta = shortestLongitudeDelta(to.longitude - from.longitude) * RADIANS_PER_DEGREE;

	const latitudeTerm = Math.sin(latitudeDelta / 2);
	const longitudeTerm = Math.sin(longitudeDelta / 2);
	const haversine =
		latitudeTerm * latitudeTerm +
		Math.cos(fromLatitude) * Math.cos(toLatitude) * longitudeTerm * longitudeTerm;
	// Rounding can push the term a hair outside [0, 1], where the root is NaN.
	const bounded = Math.min(Math.max(haversine, 0), 1);
	return 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(bounded), Math.sqrt(1 - bounded));
}

/** The length of a line through `path`, in meters. */
export function pathLengthMeters(path: readonly Coordinate[]): number {
	let length = 0;
	for (const [from, to] of adjacentPairs(path)) {
		length += distanceMeters(from, to);
	}
	return length;
}

/** The box around `points`, or `null` when there are none. */
export function boundsOf(points: Iterable<Coordinate>): Bounds | null {
	let bounds: Bounds | null = null;
	for (const { latitude, longitude } of points) {
		bounds =
			bounds === null
				? { south: latitude, west: longitude, north: latitude, east: longitude }
				: {
						south: Math.min(bounds.south, latitude),
						west: Math.min(bounds.west, longitude),
						north: Math.max(bounds.north, latitude),
						east: Math.max(bounds.east, longitude)
					};
	}
	return bounds;
}

/**
 * `points`, each longitude moved by whole turns to within half a turn of the
 * one before, so a line across the antimeridian goes the short way: 179.99
 * then -179.99 becomes 179.99 then 180.01. A map draws and frames a line
 * like that over the seam, and a point between two of them falls between
 * them. Distances come out the same either way.
 */
export function continuousLongitudes<Point extends Coordinate>(points: readonly Point[]): Point[] {
	let previous: number | null = null;
	return points.map((point) => {
		const longitude =
			previous === null ? point.longitude : longitudeNear(point.longitude, previous);
		previous = longitude;
		return longitude === point.longitude ? point : { ...point, longitude };
	});
}

/** `longitude`, moved by whole turns to within half a turn of `reference`. */
export function longitudeNear(longitude: number, reference: number): number {
	return longitude + 360 * Math.round((reference - longitude) / 360);
}

/** Whether both numbers are a real place on the globe. */
export function isCoordinate(latitude: number, longitude: number): boolean {
	return (
		Number.isFinite(latitude) &&
		Number.isFinite(longitude) &&
		Math.abs(latitude) <= 90 &&
		Math.abs(longitude) <= 180
	);
}

/**
 * The point `fraction` of the way from `from` to `to`, on the straight line
 * between them in latitude and longitude, the short way round: the iOS app's
 * `RouteGeometry.interpolate`. A fraction outside 0…1 is held to it.
 */
export function interpolate(from: Coordinate, to: Coordinate, fraction: number): Coordinate {
	const bounded = Math.min(Math.max(fraction, 0), 1);
	const longitude = longitudeNear(
		from.longitude + shortestLongitudeDelta(to.longitude - from.longitude) * bounded,
		0
	);
	return {
		latitude: from.latitude + (to.latitude - from.latitude) * bounded,
		// The app's longitudes run from -180 up to 180, not to it.
		longitude: longitude === 180 ? -180 : longitude
	};
}

/** `delta` taken the short way round the globe, so 179° to -179° is 2° and not 358°. */
export function shortestLongitudeDelta(delta: number): number {
	const wrapped = ((delta + 540) % 360) - 180;
	return wrapped === -180 ? 180 : wrapped;
}
