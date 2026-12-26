import { describe, it, expect } from 'vitest';
import { surface } from './relief.fixtures.ts';
import { groundPixels } from './ground-image.ts';

describe('the Terrarium heights', () => {
	it('bridges isolated holes without losing a high tile or changing its edge', () => {
		const slope = (x: number) => 1000 + x / 4;
		const valid = groundPixels(surface(slope));
		const west = surface((x, y) => (x === 15 && y === 16 ? NaN : slope(x)));
		expect(groundPixels(west)).toEqual(valid);
		expect(groundPixels(surface((x, y) => (y === 12 ? NaN : slope(x))))).toEqual(valid);
	});
	it('leaves whole missing areas out, retaining sea and negative heights', () => {
		expect(groundPixels(surface(() => NaN))).toBeUndefined();
		expect(groundPixels(surface(() => 0))?.slice(0, 4)).toEqual(
			new Uint8ClampedArray([128, 0, 0, 255])
		);
		expect(groundPixels(surface(() => -1.5))?.slice(0, 4)).toEqual(
			new Uint8ClampedArray([127, 254, 128, 255])
		);
	});
});
