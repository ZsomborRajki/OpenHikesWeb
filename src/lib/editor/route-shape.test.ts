import { describe, expect, it } from 'vitest';
import type { EditPoint } from './edit-point.ts';
import { shapeOf } from './route-shape.ts';

/** The trailhead the walks below set out from (RouteShapeTests.swift:20). */
const TRAILHEAD = { latitude: 47.6, longitude: 12.98 };
const METERS_PER_DEGREE = 111_320;

type Corner = readonly [east: number, north: number];

/** A point so many meters east and north of the trailhead. */
function at([east, north]: Corner): EditPoint {
	return {
		latitude: TRAILHEAD.latitude + north / METERS_PER_DEGREE,
		longitude:
			TRAILHEAD.longitude +
			east / (METERS_PER_DEGREE * Math.cos((TRAILHEAD.latitude * Math.PI) / 180))
	};
}

function line(corners: readonly Corner[]): EditPoint[] {
	return corners.map(at);
}

/** `route` with the leg arriving at point `index` a pause. */
function pausedAt(route: readonly EditPoint[], index: number): EditPoint[] {
	return route.map((point, at) => (at === index ? { ...point, startsSegment: true } : point));
}

/** A circle walked once round from the trailhead, a point every ten degrees. */
function circle(diameter: number): EditPoint[] {
	const radius = diameter / 2;
	return Array.from({ length: 37 }, (_, step) => {
		const angle = (step * 10 * Math.PI) / 180;
		return at([radius * Math.sin(angle), radius - radius * Math.cos(angle)]);
	});
}

describe('the shape of a line', () => {
	it('round a square and back to the start is a loop', () => {
		expect(
			shapeOf(
				line([
					[0, 0],
					[0, 1000],
					[1000, 1000],
					[1000, 0],
					[0, 0]
				])
			)
		).toBe('loop');
	});

	it('up a path and down it again is out and back', () => {
		expect(
			shapeOf(
				line([
					[0, 0],
					[0, 2000],
					[0, 0]
				])
			)
		).toBe('outAndBack');
	});

	it('of a path that bends back on itself, walked there and back, is out and back', () => {
		const wayOut: Corner[] = [
			[0, 0],
			[3000, 0],
			[3000, -3000],
			[-1000, -3000]
		];

		expect(shapeOf(line([...wayOut, ...wayOut.toReversed().slice(1)]))).toBe('outAndBack');
	});

	it('of a walk that ends somewhere else is point to point', () => {
		expect(
			shapeOf(
				line([
					[0, 0],
					[0, 2000],
					[1500, 2500]
				])
			)
		).toBe('pointToPoint');
	});

	it('of a loop stopped across the car park is a loop, and of one stopped down the road is not', () => {
		const square: Corner[] = [
			[0, 0],
			[0, 1000],
			[1000, 1000],
			[1000, 0]
		];

		expect(shapeOf(line([...square, [100, 0]]))).toBe('loop');
		expect(shapeOf(line([...square, [200, 0]]))).toBe('pointToPoint');
	});

	it('round a loop twice is a loop', () => {
		const lap: Corner[] = [
			[0, 1000],
			[1000, 1000],
			[1000, 0],
			[0, 0]
		];

		expect(shapeOf(line([[0, 0], ...lap, ...lap]))).toBe('loop');
	});

	it('of a loop with a short path to it is a loop, and of a long path to a small loop is out and back', () => {
		expect(
			shapeOf(
				line([
					[0, 0],
					[0, 500],
					[0, 1500],
					[1000, 1500],
					[1000, 500],
					[0, 500],
					[0, 0]
				])
			)
		).toBe('loop');
		expect(
			shapeOf(
				line([
					[0, 0],
					[0, 3000],
					[0, 3250],
					[250, 3250],
					[250, 3000],
					[0, 3000],
					[0, 0]
				])
			)
		).toBe('outAndBack');
	});

	it('takes a way back fifteen meters beside the way out for the same path, and eighty meters off for another', () => {
		expect(
			shapeOf(
				line([
					[0, 0],
					[0, 2000],
					[15, 2000],
					[15, 0]
				])
			)
		).toBe('outAndBack');
		expect(
			shapeOf(
				line([
					[0, 0],
					[0, 2000],
					[80, 2000],
					[80, 0],
					[0, 0]
				])
			)
		).toBe('loop');
	});

	it.each([160, 200, 400])('of a small loop, %d m across, is a loop', (diameter) => {
		expect(shapeOf(circle(diameter))).toBe('loop');
	});

	it('is none for a walk a pause carried somewhere else, and a loop for one paused where the hiker stood', () => {
		const shuttle = line([
			[0, 0],
			[0, 2000],
			[2000, 1000],
			[0, 0]
		]);
		const lunch = line([
			[0, 0],
			[0, 1000],
			[1000, 1000],
			[1010, 1000],
			[1000, 0],
			[0, 0]
		]);

		expect(shapeOf(shuttle)).toBe('loop');
		expect(shapeOf(pausedAt(shuttle, 2))).toBeNull();
		expect(shapeOf(pausedAt(lunch, 3))).toBe('loop');
	});

	it('lets a pause move the walk as far as a loop’s two ends may be apart', () => {
		const wayOut: Corner[] = [
			[0, 0],
			[0, 1000],
			[1000, 1000]
		];

		expect(shapeOf(pausedAt(line([...wayOut, [1000, 1100], [1000, 0], [0, 0]]), 3))).toBe('loop');
		expect(shapeOf(pausedAt(line([...wayOut, [1000, 1200], [1000, 0], [0, 0]]), 3))).toBeNull();
		expect(
			shapeOf(
				pausedAt(
					line([
						[0, 0],
						[0, 2000],
						[0, 0]
					]),
					0
				)
			)
		).toBe('outAndBack');
	});

	it('is none for a line that never left its start, or has a coordinate that is no number', () => {
		expect(shapeOf([])).toBeNull();
		expect(shapeOf([at([0, 0])])).toBeNull();
		expect(
			shapeOf(
				line([
					[0, 0],
					[0, 100],
					[0, 0]
				])
			)
		).toBeNull();
		expect(shapeOf(circle(140))).toBeNull();
		const broken = { latitude: Number.NaN, longitude: 12.98 };
		expect(shapeOf([broken, at([0, 0]), broken])).toBeNull();
	});

	it('of a line longer than its sample budget is read the same way', () => {
		const farEnd = 20_000 * 10 * 2;

		expect(
			shapeOf(
				line([
					[0, 0],
					[0, farEnd],
					[0, 0]
				])
			)
		).toBe('outAndBack');
		expect(
			shapeOf(
				line([
					[0, 0],
					[0, farEnd],
					[farEnd, farEnd],
					[farEnd, 0],
					[0, 0]
				])
			)
		).toBe('loop');
	});

	it('of a walk across the antimeridian and back is out and back', () => {
		const walk = [179.99, -179.99, 179.99].map((longitude) => ({ latitude: 60, longitude }));

		expect(shapeOf(walk)).toBe('outAndBack');
	});

	it('lets a loop’s two ends be 150 m apart and no more, and so a pause', () => {
		const square: Corner[] = [
			[0, 0],
			[0, 1000],
			[1000, 1000],
			[1000, 0]
		];
		const wayOut: Corner[] = [
			[0, 0],
			[0, 1000],
			[1000, 1000]
		];

		expect(shapeOf(line([...square, [145, 0]]))).toBe('loop');
		expect(shapeOf(line([...square, [155, 0]]))).toBe('pointToPoint');
		expect(shapeOf(pausedAt(line([...wayOut, [1000, 1145], [1000, 0], [0, 0]]), 3))).toBe('loop');
	});

	it('calls a walk out and back once half its way back retraces the way out, and not short of it', () => {
		// Up 2 km, down again, and round a small square at the start: a little over half the way back retraced.
		const walk = line([
			[0, 0],
			[0, 2000],
			[0, 0],
			[290, 0],
			[290, -290],
			[0, -290],
			[0, 0]
		]);

		expect(shapeOf(walk)).toBe('outAndBack');
	});

	it('takes a way back 25 m off for the same path, and one heading back diagonally for a way back', () => {
		const zigzag: Corner[] = Array.from({ length: 143 }, (_, leg) => [
			leg % 2 === 0 ? 0 : 14,
			2000 - leg * 14
		]);

		expect(
			shapeOf(
				line([
					[0, 0],
					[0, 2000],
					[25, 2000],
					[25, 0]
				])
			)
		).toBe('outAndBack');
		expect(shapeOf(line([[0, 0], [0, 2000], ...zigzag, [0, 0]]))).toBe('outAndBack');
	});

	it('keeps a long walk’s far bank another path, the samples no further apart than its length asks', () => {
		const farEnd = 200_000;

		expect(
			shapeOf(
				line([
					[0, 0],
					[0, farEnd],
					[120, farEnd],
					[120, 0],
					[0, 0]
				])
			)
		).toBe('loop');
	});
});
