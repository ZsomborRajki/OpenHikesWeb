import { describe, expect, it } from 'vitest';
import { routePieces } from './route.ts';

describe('route', () => {
	it('keeps an unbroken route as one piece', () => {
		const route = [
			{ latitude: 0, longitude: 0 },
			{ latitude: 0, longitude: 1 }
		];

		expect(routePieces(route)).toEqual([route]);
	});

	it('cuts a route where a segment starts', () => {
		const first = { latitude: 0, longitude: 0 };
		const second = { latitude: 0, longitude: 1 };
		const third = { latitude: 5, longitude: 5, startsSegment: true };
		const fourth = { latitude: 5, longitude: 6 };

		expect(routePieces([first, second, third, fourth])).toEqual([
			[first, second],
			[third, fourth]
		]);
	});

	it('opens no empty piece for a break on the first point', () => {
		const route = [
			{ latitude: 0, longitude: 0, startsSegment: true },
			{ latitude: 0, longitude: 1 }
		];

		expect(routePieces(route)).toEqual([route]);
	});

	it('has no pieces in an empty route', () => {
		expect(routePieces([])).toEqual([]);
	});
});
