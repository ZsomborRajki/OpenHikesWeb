import { describe, expect, it } from 'vitest';
import { trailFacts } from './curated-trail-facts.ts';
import { ALL_TRAILS, lengthDraft, shownLength, readFilters, trailPage } from './trail-filters.ts';

const center = { latitude: 0, longitude: 0 };
function trail(id: number, lengthMeters: number, network = 'lwn', loop = true) {
	const coordinate = { latitude: 0, longitude: 0.001 * id };
	const route = [center, coordinate];
	return {
		relationId: id,
		name: 'Trail ' + String(id),
		coordinate,
		route,
		lengthMeters,
		box: { north: 0, south: 0, west: 0, east: coordinate.longitude },
		facts: trailFacts(
			new Map([
				['network', network],
				['roundtrip', loop ? 'yes' : 'no'],
				['colour', 'red']
			]),
			route
		)
	};
}

describe('choosing day hikes', () => {
	it('takes miles only from the form and keeps unchanged bounds precise', () => {
		const min = lengthDraft(1.001);
		const max = { text: '3,5', miles: true };
		expect(shownLength(min, true)).toBe('0.622');
		expect(shownLength(max, false)).toBe('5.633');
		expect(readFilters(new URLSearchParams(), { min, max })).toEqual({
			...ALL_TRAILS,
			minimum: 1.001,
			maximum: 5.633
		});
		expect(shownLength(lengthDraft(999999.999), true)).toBe('621371.191');
		expect(
			readFilters(new URLSearchParams(), { min, max: { text: '621371.191', miles: true } })
		).toMatchObject({ maximum: 999999.998 });
		expect(
			readFilters(new URLSearchParams(), { min, max: { text: '621371.192', miles: true } })
		).toBe('length');
		expect(shownLength({ text: 'bad', miles: true }, false)).toBe('bad');
	});
	it('filters before ranking and paging and reports all matches', () => {
		const first = Array.from({ length: 25 }, (_, i) => trail(i + 1, 5000));
		const rest = Array.from({ length: 30 }, (_, i) => trail(26 + i, 8000));
		const result = trailPage(
			[...first, ...rest.reverse()],
			center,
			{ ...ALL_TRAILS, minimum: 8 },
			25
		);
		expect(result.count).toBe(30);
		expect(result.trails).toHaveLength(25);
		expect(result.trails[0]?.relationId).toBe(26);
		expect(result.trails.at(-1)?.relationId).toBe(50);
	});
	it('combines inclusive lengths, loops, network and color', () => {
		const trails = [
			trail(1, 8000, 'RWN'),
			trail(2, 15000, 'rwn'),
			trail(3, 7999, 'rwn'),
			trail(4, 15001, 'rwn'),
			trail(5, 9000, 'rwn', false),
			trail(6, 9000)
		];
		const filters = {
			...ALL_TRAILS,
			minimum: 8,
			maximum: 15,
			network: 'rwn',
			loops: true,
			color: 'red'
		} as const;
		expect(trailPage(trails, center, filters, 25).trails).toEqual(trails.slice(0, 2));
		expect(trailPage(trails, center, { ...filters, color: 'blue' }, 25).count).toBe(0);
	});
	it('orders all matches by length or natural name, with distance then relation breaking ties', () => {
		const trails = [
			trail(10, 1000),
			trail(3, 5000),
			trail(2, 5000),
			{ ...trail(2, 5000), relationId: 42 }
		];
		for (const sort of ['length', 'name'] as const) {
			const { trails: rows } = trailPage(trails, center, { ...ALL_TRAILS, sort }, 3);
			expect(rows.map((t) => t.relationId)).toEqual(sort === 'length' ? [10, 2, 42] : [2, 42, 3]);
		}
	});
	it('accepts a decimal comma and refuses invalid or reversed lengths', () => {
		expect(readFilters(new URLSearchParams('min=,5&max=3.75'))).toEqual({
			...ALL_TRAILS,
			minimum: 0.5,
			maximum: 3.75
		});
		expect(readFilters(new URLSearchParams('min=8&max=2'))).toBe('range');
		for (const bad of ['3km', '1e2', '-1', '1.0001', 'NaN', 'Infinity'])
			expect(readFilters(new URLSearchParams({ max: bad }))).toBe('length');
	});
});
