import { describe, expect, it } from 'vitest';
import type { Bounds, Coordinate } from '#lib/general/geodesy.ts';
import {
	isRepresentable,
	regionBounds,
	regionOf,
	regionsCovering,
	stepTouches
} from './trail-graph-grid.ts';

/** The region over the Königssee, whose square the spec's decodes were checked on. */
const KOENIGSSEE = { zoom: 12, x: 2195, y: 1428 };
/** The regions at either edge of the map just north of the equator, and Greenwich's in the same row. */
const EAST_EDGE = { zoom: 12, x: 4095, y: 2047 };
const WEST_EDGE = { zoom: 12, x: 0, y: 2047 };
const GREENWICH = { zoom: 12, x: 2048, y: 2047 };

/** The box from (0, 0) to (10, 10), longitude east and latitude north. */
const BOX: Bounds = { south: 0, west: 0, north: 10, east: 10 };

function touchesBox(start: [number, number], step: [number, number]): boolean {
	return stepTouches(
		{ longitude: start[0], latitude: start[1] },
		{ longitude: start[0] + step[0], latitude: start[1] + step[1] },
		BOX
	);
}

function crosses(
	start: [number, number],
	end: [number, number],
	region: typeof KOENIGSSEE
): boolean {
	return stepTouches(
		{ latitude: start[0], longitude: start[1] },
		{ latitude: end[0], longitude: end[1] },
		regionBounds(region)
	);
}

/** A point in each of `count` regions running east, one after the next. */
function regionsEast(count: number): Coordinate[] {
	return Array.from({ length: count }, (_, index) => ({
		latitude: 47.7,
		longitude: 10 + index * 0.1
	}));
}

describe('the trail graph’s regions', () => {
	it('finds the slippy-map tile of zoom 12 a point lies in', () => {
		expect(regionOf({ latitude: 47.73, longitude: 12.95 })).toEqual(KOENIGSSEE);
		expect(regionOf({ latitude: 0, longitude: 0 })).toEqual({ zoom: 12, x: 2048, y: 2048 });
		expect(regionOf({ latitude: -33.9, longitude: 151.2 })).toEqual({ zoom: 12, x: 3768, y: 2458 });
	});

	it('wraps the antimeridian round to the first column', () => {
		expect(regionOf({ latitude: 0.01, longitude: 180 })).toEqual({ zoom: 12, x: 0, y: 2047 });
		expect(regionOf({ latitude: 0.01, longitude: -180 })).toEqual({ zoom: 12, x: 0, y: 2047 });
	});

	it('puts the edge of the slippy map in its first and last rows', () => {
		expect(regionOf({ latitude: 85.0511287798066, longitude: 0 })?.y).toBe(0);
		expect(regionOf({ latitude: -85.0511287798066, longitude: 0 })?.y).toBe(4095);
	});

	it.each([
		[85.06, 0],
		[-85.06, 0],
		[0, 180.1],
		[Number.NaN, 0]
	])('finds no region for (%d, %d), off the slippy map', (latitude, longitude) => {
		expect(isRepresentable({ latitude, longitude })).toBe(false);
		expect(regionOf({ latitude, longitude })).toBeNull();
	});

	it('lists the regions a line reaches once each, in the order it reaches them', () => {
		const line = [
			{ latitude: 47.73, longitude: 12.95 },
			{ latitude: 47.73, longitude: 13.05 },
			{ latitude: 47.731, longitude: 12.951 },
			{ latitude: 90, longitude: 0 },
			{ latitude: 47.6, longitude: 12.95 }
		];

		expect(regionsCovering(line)).toEqual({
			regions: [KOENIGSSEE, { zoom: 12, x: 2196, y: 1428 }, { zoom: 12, x: 2195, y: 1430 }],
			isTruncated: false
		});
	});

	it('reads no more than the first 24 regions of a line, and says it goes on past them', () => {
		const line = regionsEast(40);

		const { regions, isTruncated } = regionsCovering(line);

		expect(regions).toHaveLength(24);
		expect(regions[0]).toEqual(regionOf(line[0] ?? { latitude: 0, longitude: 0 }));
		expect(regions.at(-1)).toEqual(regionOf(line[23] ?? { latitude: 0, longitude: 0 }));
		expect(isTruncated).toBe(true);
	});

	it('reads the whole of a line that reaches 24 regions and comes back through them', () => {
		const line = regionsEast(24);

		const { regions, isTruncated } = regionsCovering([...line, ...line.toReversed()]);

		expect(regions).toHaveLength(24);
		expect(isTruncated).toBe(false);
	});

	it('bounds a region by its tile’s edges', () => {
		const bounds = regionBounds(KOENIGSSEE);

		expect(bounds.west).toBeCloseTo(12.919921875, 12);
		expect(bounds.east).toBeCloseTo(13.0078125, 12);
		expect(bounds.north).toBeCloseTo(47.75409797968, 9);
		expect(bounds.south).toBeCloseTo(47.69497434186, 9);
		expect(regionOf({ latitude: bounds.north - 1e-9, longitude: bounds.west })).toEqual(KOENIGSSEE);
	});

	it('finds a step through a box, or inside it', () => {
		expect(touchesBox([-5, 5], [20, 0])).toBe(true);
		expect(touchesBox([-5, -5], [20, 20])).toBe(true);
		expect(touchesBox([2, 2], [3, 4])).toBe(true);
	});

	it('finds a step along an edge, or through a corner only', () => {
		expect(touchesBox([-5, 10], [20, 0])).toBe(true);
		expect(touchesBox([0, -5], [0, 20])).toBe(true);
		expect(touchesBox([-5, 5], [10, -10])).toBe(true);
	});

	it('finds no step that stops short of a box or passes beside it', () => {
		expect(touchesBox([-5, 5], [4, 0])).toBe(false);
		expect(touchesBox([-5, 11], [20, 0])).toBe(false);
		expect(touchesBox([-5, 6], [10, 10])).toBe(false);
		expect(touchesBox([0, 11], [0, 5])).toBe(false);
	});

	it.each([
		['east', [0.01, 179.9], [0.01, -179.9]],
		['west', [0.01, -179.9], [0.01, 179.9]]
	] as const)(
		'reads a step %s across the antimeridian into the regions at both edges of the map, and none at Greenwich',
		(_, start, end) => {
			expect(crosses([...start], [...end], EAST_EDGE)).toBe(true);
			expect(crosses([...start], [...end], WEST_EDGE)).toBe(true);
			expect(crosses([...start], [...end], GREENWICH)).toBe(false);
			expect(crosses([...start], [...end], { zoom: 12, x: 2, y: 2047 })).toBe(false);
			expect(crosses([...start], [...end], { zoom: 12, x: 4093, y: 2047 })).toBe(false);
		}
	);

	it('reads a step beside the antimeridian into no region across it', () => {
		expect(crosses([0.01, 179.95], [0.01, 179.99], EAST_EDGE)).toBe(true);
		expect(crosses([0.01, 179.95], [0.01, 179.99], WEST_EDGE)).toBe(false);
		expect(crosses([0.01, -179.99], [0.01, -179.95], WEST_EDGE)).toBe(true);
		expect(crosses([0.01, -179.99], [0.01, -179.95], EAST_EDGE)).toBe(false);
	});

	it('reads an ordinary step into a region it crosses or reaches, and not past it', () => {
		const bounds = regionBounds(KOENIGSSEE);
		const middle = (bounds.south + bounds.north) / 2;

		expect(crosses([middle, bounds.west - 0.01], [middle, bounds.east + 0.01], KOENIGSSEE)).toBe(
			true
		);
		expect(crosses([middle, bounds.west - 0.01], [middle, bounds.west], KOENIGSSEE)).toBe(true);
		expect(
			crosses([bounds.north + 0.001, bounds.west], [bounds.north + 0.001, bounds.east], KOENIGSSEE)
		).toBe(false);
		// Its box overlaps the region's, and the step itself goes round the north-west corner.
		expect(
			crosses(
				[bounds.north - 0.01, bounds.west - 0.03],
				[bounds.north + 0.03, bounds.west + 0.01],
				KOENIGSSEE
			)
		).toBe(false);
	});
});
