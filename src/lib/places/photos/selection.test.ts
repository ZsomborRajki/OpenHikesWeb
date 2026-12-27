import { describe, it, expect } from 'vitest';
import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { photoCenter } from '#lib/general/photo-square.ts';
import { areaPhotos, trailPhotos } from './selection.ts';
import { photo } from './media.fixtures.ts';

const point = (longitude: number, latitude = 0) => ({ longitude, latitude });
const walk = trailPhotos([point(0), point(0.12)]);
const area = areaPhotos({
	center: point(0),
	bounds: { east: 0.1, west: -0.1, north: 0.02, south: -0.02 }
});

describe('The Commons selection', () => {
	it('keeps only cameras within 100 meters and pins them to the trail, not the gap', async () => {
		const query = trailPhotos([
			point(0),
			point(0.01),
			{ ...point(0.1), startsSegment: true },
			point(0.11)
		]);
		const picked = await query.choose([
			photo(3, 0.105, 0),
			photo(1, 0.005, 0.00089),
			photo(2, 0.005, 0.0009),
			photo(4, 0.05, 0)
		]);
		expect(picked.map((p) => p.photo.id)).toEqual([1, 3]);
		expect(picked[0]?.pin.latitude).toBe(0);
		expect(picked[1]?.meters).toBeCloseTo(1667.93, 1);
		expect(query.squares).toHaveLength(2);
		expect(await trailPhotos([point(0), point(50)]).choose([photo()])).toEqual([]);
	});
	it('takes a dozen in walking order, preferring a closer camera per stretch before filling gaps', async () => {
		const all = Array.from({ length: 12 }, (_, i) => photo(i + 1, i / 100 + 0.001, 0.0002));
		const picked = await walk.choose([...all, photo(13, 0.001, 0), photo(14, 0.002, 0)]);
		expect(picked.map((p) => p.photo.id)).toEqual([13, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
		expect(walk.squares.length).toBeLessThan(8);
		expect(trailPhotos([point(0), point(1)]).squares).toHaveLength(16);
	});
	it('only fills uncovered stretches beyond the author allowance, breaking ties by page id', async () => {
		const one = [7, 1, 3, 4, 5, 6, 2].map((n) => ({
			...photo(n, n < 5 ? 0.001 : 0.022, 0),
			author: 'One'
		}));
		expect((await walk.choose(one)).map((p) => p.photo.id)).toEqual([1, 2, 3, 5]);
		expect((await walk.choose([...one, photo(9, 0.021, 0)])).map((p) => p.photo.id)).toEqual([
			1, 2, 3, 9
		]);
	});
	it('keeps photos inside the visible rectangle and ten kilometers, spreading over sixteen cells', () => {
		const grid = Array.from({ length: 16 }, (_, i) =>
			photo(i + 1, ((i % 4) - 1.5) * 0.041, (Math.floor(i / 4) - 1.5) * 0.01)
		);
		const kept = area.choose([
			photo(17, 0.001, 0.001),
			photo(18, 0.095, 0),
			photo(19, 0, 0.021),
			...grid
		]);
		expect(kept).toHaveLength(16);
		expect(kept.every((p) => p.photo.id <= 16)).toBe(true);
		expect(kept[0]?.meters).toBeLessThan(kept[15]?.meters ?? 0);
		expect(area.squares.length).toBeLessThanOrEqual(16);
	});
	it('covers boundary photos from actual public square centers within the search budget', () => {
		const area = areaPhotos({
			center: point(8.25, 49.35),
			bounds: { south: 49.25, north: 49.45, west: 8.09, east: 8.41 }
		});
		const trail = trailPhotos([point(0), point(1.55)]);
		const nearest = (squares: number[], camera: Coordinate) =>
			Math.min(
				...squares.map((square) => distanceMeters(photoCenter(square) ?? point(90), camera))
			);
		expect(area.squares.length).toBeLessThanOrEqual(16);
		expect(nearest(area.squares, point(8.157, 49.2842))).toBeLessThan(4500);
		expect(trail.squares).toHaveLength(16);
		expect(nearest(trail.squares, point(0.075))).toBeLessThan(4500);
	});
	it('wraps the date line and bounds the search on a wide map', () => {
		const world = areaPhotos({
			center: point(180),
			bounds: { east: 181, west: 179, south: -1, north: 1 }
		});
		expect(world.squares.length).toBeLessThanOrEqual(16);
		expect(world.choose([photo(1, -179.99, 0)])[0]?.pin.longitude).toBeCloseTo(180.01);
	});
});
