import { describe, expect, it } from 'vitest';
import { assemble } from './curated-trail-decoding.ts';

function way(role: string, ...longitudes: number[]) {
	return { role, points: longitudes.map((longitude) => ({ latitude: 0, longitude })) };
}

function line(...ways: ReturnType<typeof way>[]) {
	return (assemble({ id: 1, tags: new Map<string, string>(), ways })?.route ?? []).map(
		(point) => point.longitude
	);
}

describe('joining the ways of a day hike', () => {
	it('grows both ways from the middle, turning members and dropping shared points', () => {
		expect(
			line(
				way('', 2, 3),
				way('main', 1, 0),
				way('forward', 4, 3),
				way('backward', 1, 2),
				way('approach', 4, 10)
			)
		).toEqual([0, 1, 2, 3, 4]);
	});

	it('takes all roles only where no main role is used', () => {
		expect(line(way('custom', 1, 2), way('other', 2, 3))).toEqual([1, 2, 3]);
		expect(line(way('main', 1), way('custom', 2, 3))).toEqual([]);
	});

	it('uses the longest connected run only if it accounts for at least sixty percent', () => {
		expect(line(way('', 0, 1), way('', 2, 5))).toEqual([2, 5]);
		expect(line(way('', 0, 1), way('', 2, 3))).toEqual([]);
		expect(line(way('', 0, 0))).toEqual([]);
	});

	it('rounds ends at seven places, away from zero at a tie', () => {
		expect(line(way('', -1, -0.00000005), way('', -0.0000001, 1))).toEqual([-1, -0.00000005, 1]);
	});

	it('leaves out points past the map’s edge', () => {
		expect(
			line({ ...way('', 0, 1), points: [{ latitude: 89, longitude: 0 }, ...way('', 1, 2).points] })
		).toEqual([1, 2]);
	});
});
