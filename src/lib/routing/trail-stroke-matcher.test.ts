import { describe, it, expect } from 'vitest';
import { distanceMeters, pathLengthMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { ground, ridge, side, stroke } from './trail-stroke.fixtures.ts';
import { matchStroke, withoutSpurs } from './trail-stroke-matcher.ts';
import { candidates } from './stroke-transition.ts';
import { looseCuts } from './trail-stroke.ts';

function match(points: Coordinate[], road?: number) {
	return matchStroke(stroke(points), ground(road), () => undefined);
}
function onRidge(point: Coordinate) {
	return distanceMeters(point, ridge(point.latitude)) < 0.5;
}

describe('the iOS stroke matcher ground', () => {
	it.each([
		['an unsteady finger', [ridge(47.718, 15), ridge(47.7215, -12), ridge(47.726, 18)], undefined],
		['a nearer spur at a junction', [ridge(47.718, 20), ridge(47.726, 20)], undefined],
		['a nearer road', [ridge(47.719, 17), ridge(47.725, 17)], 30]
	] as const)('keeps to the ridge despite %s', async (_, line, road) => {
		const pieces = await match([...line], road);
		expect(pieces).toHaveLength(1);
		expect(pieces[0]?.matched).toBe(true);
		const path = pieces[0]?.coordinates ?? [];
		expect(path.every(onRidge)).toBe(true);
		const latitudes = path.map((p) => p.latitude);
		expect(latitudes).toEqual([...latitudes].sort((a, b) => a - b));
		expect(latitudes[0]).toBeCloseTo(line[0].latitude, 4);
		expect(latitudes.at(-1)).toBeCloseTo(Number(line.at(-1)?.latitude), 4);
		expect(Math.abs(pathLengthMeters(path) - pathLengthMeters(line))).toBeLessThan(15);
	});
	it('turns onto the side path at the junction', async () => {
		const pieces = await match([ridge(47.718, -10), ridge(47.722, 5), side(12.8377, 12)]);
		expect(pieces).toHaveLength(1);
		const line = pieces[0]?.coordinates ?? [];
		expect(line).toContainEqual(expect.objectContaining(ridge(47.722)));
		expect(line.every((p) => p.latitude <= 47.72201)).toBe(true);
		expect(line.at(-1)?.longitude).toBeCloseTo(12.8377, 4);
		expect(line.at(-1)?.latitude).toBeCloseTo(47.722, 5);
	});
	it('keeps the nearest candidate per way, closest first', () => {
		const index = ground();
		expect(
			candidates(index, ridge(47.722, 30), 250).map((c) => index.walking.edges[c.edge]?.wayId)
		).toEqual([20, 10]);
	});
	it('leaves the ridge where the finger does and joins the two pieces', async () => {
		const pieces = await match([ridge(47.718, 10), ridge(47.72, 10), ridge(47.7205, -900)]);
		expect(pieces.map((p) => p.matched)).toEqual([true, false]);
		expect(pieces[0]?.coordinates.every(onRidge)).toBe(true);
		expect(pieces[0]?.coordinates.at(-1)).toEqual(pieces[1]?.coordinates[0]);
		expect(pieces[1]?.coordinates.at(-1)?.longitude).toBeLessThan(12.8217);
	});
	it('keeps all the bends of a loose stretch with three stops', async () => {
		const points = [ridge(47.718, -1500), ridge(47.722, -1900), ridge(47.726, -1500)];
		const pieces = await match(points);
		expect(pieces).toHaveLength(1);
		expect(pieces[0]?.matched).toBe(false);
		const path = pieces[0]?.coordinates ?? [];
		expect(looseCuts(path, 40)).toHaveLength(3);
		expect(path[0]).toEqual(points[0]);
		expect(path.at(-1)).toEqual(points[2]);
	});
	it('removes a short spur but keeps a visit to a dead end', () => {
		const a = ridge(47.718),
			b = ridge(47.719),
			c = ridge(47.72);
		const spur = (meters: number) => [a, b, ridge(47.719, meters), b, c];
		expect(withoutSpurs(spur(20), 40)).toEqual([a, b, c]);
		expect(withoutSpurs(spur(200), 40)).toEqual(spur(200));
	});
});
