//
// Where a height is among the tile server's elevation squares, as the iOS
// app files them (ElevationSquareGrid.swift).
//
// The heights are the Copernicus DEM's at 30 m (GLO-30): posts, each a height
// measured at a point, the first on a degree tile's north-west corner, one
// every arc-second southward and, eastward, as many to a degree as the band
// of latitude keeps: 3,600 below 50°, fewer poleward, so a post is about 30 m
// from the next everywhere. Rows are counted from the North Pole and columns
// east from the antimeridian, as Copernicus' run.
//
// A square is an eighth of a degree each way: 450 rows, and an eighth of the
// band's columns. In the archive it is the tile at its column and row, at
// zoom 12. A height between posts is the plane through the four around it,
// each row at its own spacing, which differ only across a band's edge; the
// four can be in up to four squares.
//

import type { Coordinate } from '#lib/general/geodesy.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';

/** One square: an eighth of a degree each way, rows from the North Pole, columns east from the antimeridian. */
export interface ElevationSquare {
	readonly row: number;
	readonly column: number;
}

/** One post: rows an arc-second apart from the North Pole, columns east at the spacing of its band. */
export interface ElevationPost {
	readonly row: number;
	readonly column: number;
}

/**
 * The four posts a height at a point is read from, and how far between them
 * the point is: east of the western post on each row, and south of the
 * northern row, each from 0 to 1.
 */
export interface Neighborhood {
	readonly northWest: ElevationPost;
	readonly northEast: ElevationPost;
	readonly southWest: ElevationPost;
	readonly southEast: ElevationPost;
	readonly northEastward: number;
	readonly southEastward: number;
	readonly southward: number;
}

export const SQUARES_PER_DEGREE = 8;
/** Posts in a degree of latitude, one an arc-second, in every band. */
export const POSTS_PER_DEGREE_OF_LATITUDE = 3600;
export const ROWS_PER_SQUARE = POSTS_PER_DEGREE_OF_LATITUDE / SQUARES_PER_DEGREE;
const QUARTER_TURN = 90;
const HALF_TURN = 180;
const FULL_TURN = 360;
/** Rows of posts from pole to pole. The South Pole's own row is no tile's. */
const POST_ROWS = HALF_TURN * POSTS_PER_DEGREE_OF_LATITUDE;
/** The archive's zoom: the shallowest with as many tiles a side as squares (SquareArchive.swift:221-240). */
const ARCHIVE_ZOOM = 12;

/**
 * Copernicus' bands, each from the latitude it starts at poleward of the
 * equator, with its posts to a degree of longitude (ElevationSquareGrid.swift:103-130).
 */
const BANDS = [
	[0, 3600],
	[50, 2400],
	[60, 1800],
	[70, 1200],
	[80, 720],
	[85, 360]
] as const;

/**
 * Posts in a degree of longitude, in the band of the degree tile whose
 * southern edge is at `tileSouth`. A band is named by its edge nearer the
 * equator, so the tiles from 50° to 51° north and from 50° to 51° south are
 * both in the second.
 */
export function postsPerDegreeOfLongitude(tileSouth: number): number {
	const equatorward = tileSouth >= 0 ? tileSouth : -(tileSouth + 1);
	let posts: number = POSTS_PER_DEGREE_OF_LATITUDE;
	for (const [from, perDegree] of BANDS) if (from <= equatorward) posts = perDegree;
	return posts;
}

/** How many columns of posts a square in `row` holds. */
export function columnsPerSquare(row: number): number {
	const tileSouth = QUARTER_TURN - 1 - Math.floor(row / SQUARES_PER_DEGREE);
	return postsPerDegreeOfLongitude(tileSouth) / SQUARES_PER_DEGREE;
}

/** The square a post is in, and its index there, row by row from the square's north-west post. */
export function placeOf(post: ElevationPost): { square: ElevationSquare; index: number } {
	const row = Math.floor(post.row / ROWS_PER_SQUARE);
	const columns = columnsPerSquare(row);
	return {
		square: { row, column: Math.floor(post.column / columns) },
		index: (post.row % ROWS_PER_SQUARE) * columns + (post.column % columns)
	};
}

/** The archive's tile for `square`: its column across, its row down. */
export function squareTile({ row, column }: ElevationSquare): SquareTile {
	return { zoom: ARCHIVE_ZOOM, x: column, y: row };
}

/** The four posts around `point`, or `null` for a coordinate that is no place on the Earth. */
export function postsAround({ latitude, longitude }: Coordinate): Neighborhood | null {
	if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
	if (Math.abs(latitude) > QUARTER_TURN) return null;
	const position = (QUARTER_TURN - latitude) * POSTS_PER_DEGREE_OF_LATITUDE;
	const north = Math.min(Math.floor(position), POST_ROWS - 1);
	const south = Math.min(north + 1, POST_ROWS - 1);
	const northColumns = columnsAt(north, longitude);
	const southColumns = columnsAt(south, longitude);
	return {
		northWest: { row: north, column: northColumns.west },
		northEast: { row: north, column: northColumns.east },
		southWest: { row: south, column: southColumns.west },
		southEast: { row: south, column: southColumns.east },
		northEastward: northColumns.eastward,
		southEastward: southColumns.eastward,
		southward: clamped(position - north)
	};
}

/** The height the four posts give, each post's from `heightOf`: `null` when any has none. */
export function heightBetween(
	around: Neighborhood,
	heightOf: (post: ElevationPost) => number | null
): number | null {
	const northWest = heightOf(around.northWest);
	const northEast = heightOf(around.northEast);
	const southWest = heightOf(around.southWest);
	const southEast = heightOf(around.southEast);
	if (northWest === null || northEast === null || southWest === null || southEast === null) {
		return null;
	}
	const north = northWest + (northEast - northWest) * around.northEastward;
	const south = southWest + (southEast - southWest) * around.southEastward;
	return north + (south - north) * around.southward;
}

/** Every post of `around`, north-west first. */
export function postsOf(around: Neighborhood): readonly ElevationPost[] {
	return [around.northWest, around.northEast, around.southWest, around.southEast];
}

/**
 * The columns either side of `longitude` on a row of posts, at that row's
 * spacing, and how far east of the first it is. The last column's neighbor
 * to the east is the first, across the antimeridian.
 */
function columnsAt(
	row: number,
	longitude: number
): { west: number; east: number; eastward: number } {
	const tileSouth = QUARTER_TURN - 1 - Math.floor(row / POSTS_PER_DEGREE_OF_LATITUDE);
	const perDegree = postsPerDegreeOfLongitude(tileSouth);
	const count = FULL_TURN * perDegree;
	let position = ((longitude + HALF_TURN) * perDegree) % count;
	if (position < 0) position += count;
	const west = Math.min(Math.floor(position), count - 1);
	return { west, east: (west + 1) % count, eastward: clamped(position - west) };
}

function clamped(fraction: number): number {
	return Math.min(Math.max(fraction, 0), 1);
}
