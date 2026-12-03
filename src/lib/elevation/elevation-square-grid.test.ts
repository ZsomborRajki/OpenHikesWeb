import { describe, expect, it } from 'vitest';
import {
	columnsPerSquare,
	heightBetween,
	placeOf,
	postsAround,
	postsPerDegreeOfLongitude,
	squareTile,
	type ElevationPost
} from './elevation-square-grid.ts';

const ROW_STEP = 1 / 3600;

function around(latitude: number, longitude: number) {
	const found = postsAround({ latitude, longitude });
	if (found === null) throw new Error('A suite’s point is on the Earth.');
	return found;
}

describe('the elevation square grid', () => {
	it.each([
		[49, 3600],
		[50, 2400],
		[59, 2400],
		[60, 1800],
		[69, 1800],
		[70, 1200],
		[79, 1200],
		[80, 720],
		[84, 720],
		[85, 360],
		[89, 360],
		[-50, 3600],
		[-51, 2400],
		[-61, 1800],
		[-71, 1200],
		[-81, 720],
		[-86, 360],
		[-90, 360]
	])('gives the tile south at %i° Copernicus’ %i posts a degree of longitude', (south, posts) => {
		expect(postsPerDegreeOfLongitude(south)).toBe(posts);
	});

	it('divides every band’s columns into eight squares a degree', () => {
		for (let row = 0; row < 1440; row += 1) {
			expect(Number.isInteger(columnsPerSquare(row))).toBe(true);
		}
		expect(columnsPerSquare(338)).toBe(450);
		expect(columnsPerSquare(300)).toBe(300);
	});

	it('places a post in its square, counted row by row from the square’s north-west post', () => {
		expect(placeOf({ row: 152_101, column: 693_002 })).toEqual({
			square: { row: 338, column: 1540 },
			index: 1 * 450 + 2
		});
		// North of 50°, a square is 300 columns wide.
		expect(placeOf({ row: 135_001, column: 601 })).toEqual({
			square: { row: 300, column: 2 },
			index: 1 * 300 + 1
		});
	});

	it('files a square under the archive’s tile at its column and row', () => {
		expect(squareTile({ row: 338, column: 1543 })).toEqual({ zoom: 12, x: 1543, y: 338 });
	});

	it('reads a point on a post off that post alone', () => {
		const posts = around(47.5, 12.5);

		expect(posts.northWest).toEqual({ row: 153_000, column: 693_000 });
		expect([posts.northEastward, posts.southward]).toEqual([0, 0]);
		expect(heightBetween(posts, ({ row, column }) => row * 10 + column)).toBe(
			153_000 * 10 + 693_000
		);
	});

	it('reads a height between posts off the plane through the four around it', () => {
		const posts = around(47.5 - 0.25 * ROW_STEP, 12.5 + 0.75 * ROW_STEP);
		const height = heightBetween(
			posts,
			({ row, column }) => 1000 + (row - 153_000) * 4 + (column - 693_000) * 8
		);

		expect(posts.southWest).toEqual({ row: 153_001, column: 693_000 });
		expect(posts.northEast).toEqual({ row: 153_000, column: 693_001 });
		expect(height).toBeCloseTo(1000 + 0.25 * 4 + 0.75 * 8, 6);
	});

	it('reads each row at its own spacing either side of a band’s edge', () => {
		const posts = around(50.0001, 0.5);

		expect([posts.northWest.row, posts.southWest.row]).toEqual([143_999, 144_000]);
		expect(posts.northWest.column).toBe(180 * 2400 + 1200);
		expect(posts.southWest.column).toBe(180 * 3600 + 1800);
	});

	it('takes the first column as the last one’s neighbor across the antimeridian', () => {
		const posts = around(10, 179.99999);

		expect(posts.northWest.column).toBe(360 * 3600 - 1);
		expect(posts.northEast.column).toBe(0);
		expect(around(10, -180).northWest.column).toBe(0);
		expect(around(10, 180).northWest.column).toBe(0);
	});

	it('reads the poles from the last rows there are', () => {
		expect(around(90, 0).northWest.row).toBe(0);
		expect(around(-90, 0).southWest.row).toBe(647_999);
		expect(placeOf(around(-90, 0).southWest).square.row).toBe(1439);
	});

	it.each([
		[Number.NaN, 0],
		[0, Number.NaN],
		[90.5, 0],
		[-91, 0],
		[0, Number.POSITIVE_INFINITY]
	])('finds no posts around %s, %s, which is no place on the Earth', (latitude, longitude) => {
		expect(postsAround({ latitude, longitude })).toBeNull();
	});

	it('gives no height where any of the four posts has none', () => {
		const posts = around(47.5001, 12.5001);
		const unknown: ElevationPost = posts.southEast;

		expect(heightBetween(posts, (post) => (post === unknown ? null : 500))).toBeNull();
	});
});
