import { describe, it, expect } from 'vitest';
import { photoCenter, photoSquare } from './photo-square.ts';

describe('the public photo grid', () => {
	it('shares a center across a square, including the date line and poles', () => {
		const center = (latitude: number, longitude: number) =>
			photoCenter(photoSquare({ latitude, longitude }));
		expect(center(47.701, 12.899)).toEqual({ latitude: 47.725, longitude: 12.875 });
		expect(center(47.7, 12.85)).toEqual(center(47.749, 12.89));
		expect(center(90, 180)).toEqual(center(90, -180));
		expect(center(-90, -180)).toEqual({ latitude: -89.975, longitude: -179.975 });
		expect(() => center(-91, 0)).toThrow();
		for (const bad of [null, 1.5, -1, 25920000]) expect(photoCenter(bad)).toBeNull();
	});
});
