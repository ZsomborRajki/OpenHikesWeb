import { describe, expect, it } from 'vitest';
import { isTrail, walkingCost } from './trail-highway.ts';

describe('the graph’s highways', () => {
	it.each(['path', 'footway', 'track', 'bridleway', 'steps', 'cycleway', 'via_ferrata'])(
		'counts a %s as a trail',
		(highway) => {
			expect(isTrail(highway)).toBe(true);
		}
	);

	it.each(['pedestrian', 'service', 'residential', 'primary', ''])(
		'counts a %j as no trail, a walking street included',
		(highway) => {
			expect(isTrail(highway)).toBe(false);
		}
	);

	it.each([
		['pedestrian', 1],
		['living_street', 1.2],
		['service', 1.2],
		['residential', 1.5],
		['unclassified', 1.5],
		['road', 1.5],
		['tertiary', 2],
		['tertiary_link', 2],
		['secondary', 3],
		['secondary_link', 3],
		['primary', 4],
		['primary_link', 4],
		['path', 1],
		['motorway', 1]
	])('costs a meter of %s as %d meters of trail', (highway, cost) => {
		expect(walkingCost(highway)).toBe(cost);
	});
});
