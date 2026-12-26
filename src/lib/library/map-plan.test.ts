import { describe, it, expect } from 'vitest';
import { mapPlan } from './map-plan.ts';
import { walk } from './library.fixtures.ts';
const manifest = {
	version: 1,
	revision: 1,
	basemaps: [{ name: 'planet-1', schema: 4, maximumZoom: 15 }],
	extras: [{ name: 'extras', generation: 2, minimumZoom: 4 }],
	routes: [{ name: 'routes', generation: 1, zoom: 11 }],
	routing: [{ name: 'routing', generation: 1, zoom: 12 }],
	elevation: [{ name: 'elevation', generation: 1, zoom: 12 }]
};
const point = (longitude: number, latitude = 0) => ({ longitude, latitude });
describe('A map corridor', () => {
	it('includes intermediate tiles and the squares the site reads, once each', () => {
		const paths = mapPlan(manifest, [point(-0.02), point(0.02)]);
		expect(paths).toContain('planet-1/15/16384/16384.mvt');
		expect(paths).toContain('planet-1/0/0/0.mvt');
		expect(paths).toContain('extras/15/16384/16384.mvt');
		expect(paths).toContain('routing/12/2048/2048.bin');
		expect(paths).toContain('elevation/12/1440/720.bin');
		expect(paths.some((path) => path.startsWith('routes/'))).toBe(true);
		expect(new Set(paths).size).toBe(paths.length);
		expect(mapPlan(manifest, walk().route).length).toBeLessThan(512);
	});
	it.each([14, 16])('matches the source zoom for a maximum of %i', (maximumZoom) => {
		const source = { ...manifest, basemaps: [{ name: 'planet-1', maximumZoom, schema: 4 }] };
		const paths = mapPlan(source, [point(0)]);
		const zoom = Math.min(maximumZoom, 15);
		for (const name of ['planet-1', 'extras']) {
			expect(paths.some((path) => path.startsWith(name + '/' + String(zoom) + '/'))).toBe(true);
			expect(paths.some((path) => path.startsWith(name + '/' + String(zoom + 1) + '/'))).toBe(
				false
			);
		}
	});
	it('wraps the short way, skips pauses and clips the polar margin', () => {
		const paths = mapPlan(manifest, [point(179.99), point(-179.99)]);
		expect(paths).toContain('planet-1/15/0/16384.mvt');
		expect(paths).toContain('planet-1/15/32767/16384.mvt');
		const paused = mapPlan({ ...manifest, extras: [], routes: [] }, [
			point(0),
			{ ...point(95, 85.051), startsSegment: true }
		]);
		expect(paused.some((path) => path.includes('/-'))).toBe(false);
	});
	it('refuses oversized or unrepresentable lines and missing archives before tile requests', () => {
		for (const line of [
			[],
			[point(0, 90)],
			[point(0), point(90)],
			[point(0), point(1.7)],
			Array.from({ length: 100001 }, () => point(0))
		])
			expect(() => mapPlan(manifest, line)).toThrow('size');
		expect(() => mapPlan(null, [])).toThrow('manifest');
		expect(() => mapPlan({ ...manifest, routing: [] }, [point(0)])).toThrow('manifest');
	});
});
