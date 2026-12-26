import { describe, it, expect } from 'vitest';
import type { ScreenPoint } from '../line-hit.ts';
import type { MapLine } from '../map-surface.ts';
import { exposedArea, groundHit } from './ground.ts';

const middle = { x: 0, y: 0 };
function rotated({ x, y }: ScreenPoint) {
	return { latitude: 0.01 * (x - y), longitude: 180 + 0.01 * (x + y) };
}
function project({ latitude, longitude }: { latitude: number; longitude: number }) {
	return { x: 50 * (latitude + longitude - 180), y: 50 * (longitude - 180 - latitude) };
}
const line: MapLine = {
	id: 'leg',
	pattern: 'solid',
	role: 'route',
	pieces: [
		[
			{ latitude: -1, longitude: 179 },
			{ latitude: 1, longitude: -179 }
		]
	],
	color: null,
	stretches: [],
	pressable: true
};
const ridge = ({ x, y }: ScreenPoint) => ({
	longitude: x * 1e-5,
	latitude: (y + (y >= 4 ? 100 : 0)) * 1e-5
});
const nearby = (y: number) => ({
	...line,
	pieces: [[-20, 20].map((x) => ({ longitude: x * 1e-5, latitude: y * 1e-5 }))]
});
const seen = ({ longitude, latitude }: { longitude: number; latitude: number }) => ({
	x: longitude * 1e5,
	y: latitude * 1e5
});

describe('a tilted map across the antimeridian', () => {
	it('includes the valley beyond its four ridge corners', () => {
		const area = exposedArea(middle, { x: -50, y: -50 }, { x: 50, y: 50 }, ({ x, y }) => ({
			longitude: 12 + x / 10000,
			latitude: 47.7 - y / 10000 + (Math.abs(x) < 10 && y < 10 ? 0.035 : 0)
		}));
		expect(area.bounds.north).toBeCloseTo(47.74);
		expect(area.bounds.north).toBeGreaterThan(area.center.latitude);
	});
	it('uses all four corners for a rotated search area', () => {
		expect(exposedArea(middle, { x: -50, y: -50 }, { x: 50, y: 50 }, rotated)).toEqual({
			center: { latitude: 0, longitude: 180 },
			bounds: { north: 1, south: -1, west: 179, east: 181 }
		});
	});
	it('rejects occluded ground while considering the visible slopes on both sides', () => {
		expect(groundHit([nearby(50)], middle, ridge, seen)).toBeNull();
		expect(groundHit([nearby(-30)], middle, ridge, seen)).toBeNull();
		expect(groundHit([nearby(6)], middle, ridge, seen)).toBeNull();
		expect(groundHit([nearby(2)], middle, ridge, seen)).not.toBeNull();
		const overRidge = (p: Parameters<typeof seen>[0]) => {
			const { x, y } = seen(p);
			return { x, y: y >= 104 ? y - 100 : y };
		};
		const visible = { ...nearby(-7), id: 'near' };
		const far = { ...nearby(108), id: 'far' };
		expect(groundHit([visible, nearby(6)], middle, ridge, overRidge)?.lineId).toBe('near');
		expect(groundHit([far], middle, ridge, overRidge)?.lineId).toBe('far');
		expect(groundHit([visible, nearby(6), far], middle, ridge, overRidge)?.lineId).toBe('near');
	});
	it('finds a visible sliver between ridges and reaches the edge of the hit circle', () => {
		const gap = ({ x, y }: ScreenPoint) => ({
			longitude: x * 1e-5,
			latitude: (y + (x > 2 && x < 6 && y >= 2 ? 100 : 0)) * 1e-5
		});
		const over = (p: Parameters<typeof seen>[0]) => {
			const { x, y } = seen(p);
			return { x, y: y >= 102 ? y - 100 : y };
		};
		const across = {
			...line,
			id: 'across',
			pieces: [[3, 5].map((x) => ({ longitude: x * 1e-5, latitude: 103e-5 }))]
		};
		expect(groundHit([across], middle, gap, over)?.lineId).toBe('across');
		expect(groundHit([nearby(-7), across], middle, gap, over)?.lineId).toBe('across');
		const rim = ({ x, y }: ScreenPoint) => ({
			longitude: x * 1e-5,
			latitude: (y + (y >= 9 ? 100 : 0)) * 1e-5
		});
		expect(groundHit([nearby(109.5)], middle, rim, over)).not.toBeNull();
		expect(groundHit([nearby(110.5)], middle, rim, over)).toBeNull();
	});
	it('bounds CPU terrain raycasts on a long recording', () => {
		const long = {
			...line,
			pieces: [
				Array.from({ length: 150000 }, (_, i) => ({ longitude: i / 100000 - 0.75, latitude: 0 }))
			]
		};
		let calls = 0;
		expect(
			groundHit(
				[long],
				middle,
				(p) => {
					calls++;
					return ridge(p);
				},
				seen
			)
		).not.toBeNull();
		expect(calls).toBeLessThan(25);
	});
	it('keeps long legs and dateline crossings on the correct ground', () => {
		const wrapped = {
			...line,
			pieces: [
				[
					{ longitude: 179.99, latitude: 0 },
					{ longitude: -179.99, latitude: 0 }
				]
			]
		};
		expect(groundHit([wrapped], middle, ridge, seen)).toBeNull();
		const slope = ({ x, y }: ScreenPoint) => rotated({ x, y: y + Math.max(0, Math.abs(x) - 20) });
		expect(groundHit([line], middle, slope, project)).toMatchObject({
			segmentIndex: 0,
			coordinate: { latitude: 0, longitude: -180 }
		});
		expect(groundHit([line], { x: 0, y: 9 }, slope, project)).not.toBeNull();
		expect(groundHit([line], { x: 0, y: 11 }, slope, project)).toBeNull();
		expect(groundHit([line], middle, () => rotated(middle), project)).toBeNull();
	});
});
