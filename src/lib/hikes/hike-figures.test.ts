import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { Measurements } from '#lib/general/formatting.ts';
import { aHike, TRAIL_TEXT } from './hike.fixtures.ts';
import { figureTiles, hikeSubtitle, placeKindName } from './hike-figures.ts';

const LOCALE = 'en-US';

const metric = new Measurements(LOCALE, 'metric', 'celsius');
describe('hike figures', () => {
	it('shows a walk’s figures as the app sent them, in reading order', () => {
		expect(figureTiles(aHike(), metric, en)).toEqual([
			{ caption: 'Distance', value: '5.3 km' },
			{ caption: 'Ascent', value: '202 m' },
			{ caption: 'Descent', value: '202 m' },
			{ caption: 'Highest Point', value: '721 m' },
			{ caption: 'Lowest Point', value: '519 m' },
			{ caption: 'Duration', value: '2 hr 10 min' },
			{ caption: 'Moving Time', value: '2 hr' }
		]);
	});

	it('shows a trail’s walking time as an estimate', () => {
		const tiles = figureTiles(aHike({}, TRAIL_TEXT), metric, en);

		expect(tiles.at(-1)).toEqual({ caption: 'Walking Time', value: 'About 2 hr 23 min' });
		expect(tiles.map((tile) => tile.caption)).not.toContain('Duration');
	});

	it('leaves out a figure the app did not know, and measures a missing distance', () => {
		const hike = aHike();
		const figures = {
			...hike.figures,
			distanceMeters: null,
			ascentMeters: null,
			descentMeters: null,
			highestMeters: null,
			lowestMeters: null
		};

		expect(figureTiles({ ...hike, figures }, metric, en)).toEqual([
			{ caption: 'Distance', value: '5.3 km' },
			{ caption: 'Duration', value: '2 hr 10 min' },
			{ caption: 'Moving Time', value: '2 hr' }
		]);
	});

	it.each([
		[{ kind: 'walk', recorded: true }, 'A walk recorded with OpenHikes · June 12, 2026'],
		[{ kind: 'walk', recorded: false }, 'A walk · June 12, 2026'],
		[{ kind: 'trail', recorded: false }, 'A trail · June 12, 2026']
	] as const)('says what %j is, and its day', (kind, expected) => {
		expect(hikeSubtitle(aHike(kind), LOCALE, en)).toBe(expected);
	});

	it('names a kind of place, and calls one it does not know a place', () => {
		expect(placeKindName('shelter')).toBe('Shelter');
		expect(placeKindName('hot-spring')).toBe('Place');
	});

	it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
		'calls a place of kind %j a place, not something every object has',
		(kind) => {
			expect(placeKindName(kind)).toBe('Place');
		}
	);
});
