import { describe, it, expect } from 'vitest';
import { walk } from './library.fixtures.ts';
import { split } from './records.ts';
import { ordered } from './hike-order.ts';
const { summary } = split(walk(), '1', crypto.randomUUID());
function row(
	title: string,
	date: string,
	ascentMeters: number | null,
	descentMeters: number | null,
	distanceMeters: number | null
) {
	return {
		...summary,
		title,
		date,
		figures: { ...summary.figures, ascentMeters, descentMeters, distanceMeters }
	};
}
describe('My Hikes order', () => {
	it('ranks total vertical distance and puts missing results after a measured zero', () => {
		const a = row('a', '2020-01-01', 50, 50, 100);
		const b = row('b', '2020-01-02', 20, 90, null);
		const c = row('c', '2020-01-03', 0, 0, 0);
		const d = row('d', '2020-01-04', 100, null, 100);
		expect(ordered([a, b, c, d], 'hilliest')).toEqual([b, a, c, d]);
		expect(ordered([a, b, c, d], 'longest')).toEqual([d, a, c, b]);
		expect(ordered([a, b, c, d], 'newest')).toEqual([d, c, b, a]);
	});
	it('sorts numbers by value, folding width, case and accents and giving ties to the newest', () => {
		const a = row('Écrins 02', '2020-01-01', null, null, null);
		const b = row('ECRINS ２', '2020-01-02', null, null, null);
		const c = row('Ecrins 10', '2020-01-03', null, null, null);
		expect(ordered([a, b, c], 'name', 'en')).toEqual([b, a, c]);
	});
});
