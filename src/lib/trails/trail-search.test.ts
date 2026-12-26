import { describe, it, expect } from 'vitest';
import { trailSearch, sameArea } from './trail-search.ts';

function area(longitude: number, radius: number, latitude = 0) {
	const span = radius / 111_320;
	return {
		center: { latitude, longitude },
		bounds: {
			north: latitude + span / 2,
			south: latitude - span / 2,
			west: longitude - span,
			east: longitude + span
		}
	};
}

describe('the visible area of the trail search', () => {
	it('keeps a ten kilometer published radius without widening the waymarked rectangle', () => {
		const small = area(0, 1000);
		expect(trailSearch(small)).toMatchObject({
			radiusMeters: 10000,
			boxes: [small.bounds],
			limit: 25
		});
		expect(trailSearch(area(0, 12000))?.radiusMeters).toBeCloseTo(12000);
	});
	it('switches page sizes after 40 km and refuses anything past 100 km', () => {
		expect(trailSearch(area(0, 40000))?.limit).toBe(25);
		expect(trailSearch(area(0, 40001))?.limit).toBe(50);
		expect(trailSearch(area(0, 100000))?.limit).toBe(50);
		expect(trailSearch(area(0, 100001))).toBeNull();
		expect(trailSearch(area(0, 120000, 60))?.limit).toBe(50);
		expect(trailSearch(area(0, 0))).toBeNull();
		expect(trailSearch(area(0, NaN))).toBeNull();
	});
	it('asks about just the uncovered rectangle, even across a world seam', () => {
		const small = area(0, 100);
		expect(trailSearch(small)?.boxes).toEqual([small.bounds]);
		for (const center of [539.99, -179.99]) {
			const region = area(center, 11132);
			const boxes = trailSearch(region)?.boxes;
			expect(boxes).toHaveLength(2);
			expect(boxes?.[0]?.east).toBe(180);
			expect(boxes?.[1]?.west).toBe(-180);
			expect(sameArea(region, area(center - 360, 11132))).toBe(true);
			expect(sameArea(region, area(center, 11133))).toBe(false);
		}
	});
});
