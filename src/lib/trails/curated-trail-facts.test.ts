import { describe, expect, it } from 'vitest';
import { trailFacts } from './curated-trail-facts.ts';

const route = [
	{ latitude: 0, longitude: 0 },
	{ latitude: 0, longitude: 1 }
];

describe('what a day hike’s tags say', () => {
	it('prefers the symbol color and the mapper’s round trip over the gap', () => {
		const tags = new Map(
			Object.entries({
				'osmc:symbol': ' RED :white:red_bar',
				ref: ' 411 ',
				network: 'rwn',
				from: ' A',
				to: 'B',
				via: 'C',
				operator: 'D'.repeat(65),
				website: ' https://example.org ',
				roundtrip: ' Yes '
			})
		);
		tags.set('colour', 'blue');
		expect(trailFacts(tags, route)).toEqual({
			waymark: { color: 'red', reference: '411' },
			network: 'rwn',
			origin: 'A',
			destination: 'B',
			via: 'C',
			maintainer: 'D'.repeat(64),
			website: 'https://example.org/',
			shape: 'loop'
		});
	});

	it('takes the fallback color or just a number when the symbol has no known color', () => {
		const tags = new Map([
			['osmc:symbol', ':red'],
			['colour', 'grey'],
			['roundtrip', 'no']
		]);
		expect(trailFacts(tags, [])).toMatchObject({
			waymark: { color: 'grey', reference: null },
			shape: 'pointToPoint'
		});
		expect(trailFacts(new Map([['ref', '7']]), []).waymark).toEqual({
			color: null,
			reference: '7'
		});
	});

	it('reads shape from the line only when one is present', () => {
		const empty = new Map<string, string>();
		expect(trailFacts(empty, [])).toMatchObject({ waymark: null, shape: null });
		expect(trailFacts(empty, route).shape).toBe('pointToPoint');
		expect(trailFacts(empty, [...route, { latitude: 0, longitude: 0.001 }]).shape).toBe('loop');
	});

	it.each(['javascript:alert(1)', 'broken'])('does not offer %s as a website', (website) => {
		expect(trailFacts(new Map([['website', website]]), []).website).toBeNull();
	});
});
