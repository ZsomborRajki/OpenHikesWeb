import { describe, expect, it } from 'vitest';
import { broadSlopes, fineSlopes, reach } from './smoothing.ts';

describe('the two terrain smoothings', () => {
	it('uses the Gaussian reach on each side and a wider second surface', () => {
		const width = 63;
		const sigma = new Float64Array(width).fill(1);
		const values = new Float32Array(width * width);
		const middle = (values.length - 1) / 2;
		values[middle] = 100;
		const fine = fineSlopes(values, sigma, sigma);
		const broad = broadSlopes(fine, width);
		expect(reach(1)).toBe(3);
		expect(fine[middle]).toBeCloseTo(15.924, 2);
		expect(fine[middle + 3]).toBeGreaterThan(0);
		expect(fine[middle + 4]).toBe(0);
		expect(fine[middle - 1]).toBe(fine[middle + width]);
		expect(broad[middle]).toBeLessThan(1);
		expect(broad[middle - 24]).toBeGreaterThan(0);
		expect(broad[middle - 25]).toBe(0);
	});
	it('preserves holes and does not smear a hole or wrap the end of one row into the next', () => {
		const width = 51;
		const sigma = new Float64Array(width).fill(1.3);
		const values = new Float32Array(width * width).fill(200);
		values[width - 1] = 1000;
		values[width] = NaN;
		const fine = fineSlopes(values, sigma, sigma);
		for (const surface of [fine, broadSlopes(fine, width)]) {
			expect(surface[width]).toBeNaN();
			expect(surface[width + 1]).toBe(200);
			expect(surface[width - 1]).toBeGreaterThan(200);
		}
	});
});
