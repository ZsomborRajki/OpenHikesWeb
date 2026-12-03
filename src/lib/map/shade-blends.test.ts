//
// Where the fade between two shaded stretches is drawn: over the place they
// meet, reaching the same share of the shorter stretch into each, so further
// between long stretches than between short ones, half one color and half
// the other at the point they share, and nowhere two stretches do not meet or
// do not differ. The cases of the iOS app's RouteShadeBlendTests.
//
// Stretches run north along a meridian, where meters along the line are
// meters of latitude, a point every ten meters.
//

import { describe, expect, it } from 'vitest';
import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import type { ShadedStretch } from './map-surface.ts';
import type { RouteShade } from './route-shade.ts';
import { hexRgb, shadePalette, shadePieces, type ShadePalette } from './shade-blends.ts';

const METERS_PER_DEGREE = (6_371_008.8 * Math.PI) / 180;
const ORIGIN = { latitude: 47.6, longitude: 12.9 };

const PALETTE: ShadePalette = {
	easiest: { red: 0, green: 200, blue: 0 },
	easy: { red: 255, green: 204, blue: 0 },
	moderate: { red: 255, green: 141, blue: 40 },
	hard: { red: 200, green: 0, blue: 0 },
	harder: { red: 128, green: 0, blue: 33 },
	hardest: { red: 0, green: 0, blue: 200 }
};

function at(meters: number): Coordinate {
	return { latitude: ORIGIN.latitude + meters / METERS_PER_DEGREE, longitude: ORIGIN.longitude };
}

/** A straight stretch north from `fromMeters` to `toMeters`, a point every ten meters. */
function stretch(fromMeters: number, toMeters: number, shade: RouteShade): ShadedStretch {
	const coordinates: Coordinate[] = [];
	for (let meters = fromMeters; meters <= toMeters; meters += 10) coordinates.push(at(meters));
	return { shade, coordinates };
}

/** How far north of the origin `point` is. */
function metersAt(point: Coordinate | undefined): number {
	return point === undefined ? Number.NaN : distanceMeters(at(0), point);
}

describe('shade blends', () => {
	it('draws a lone stretch as one piece in its color, end to end', () => {
		const only = stretch(0, 200, 'easiest');

		expect(shadePieces([only], PALETTE)).toEqual([
			{ color: '#00c800', coordinates: only.coordinates }
		]);
	});

	it('fades two stretches that meet in different colors across the point they share', () => {
		const pieces = shadePieces([stretch(0, 200, 'easiest'), stretch(200, 400, 'hard')], PALETTE);

		const fade = pieces.slice(1, -1);
		expect(fade).toHaveLength(16);
		expect(metersAt(fade[0]?.coordinates[0])).toBeCloseTo(200 - 0.25 * 200, 2);
		expect(metersAt(fade.at(-1)?.coordinates.at(-1))).toBeCloseTo(200 + 0.25 * 200, 2);
		expect(metersAt(fade[7]?.coordinates.at(-1))).toBeCloseTo(200, 6);
		expect(pieces[0]?.color).toBe('#00c800');
		expect(pieces.at(-1)?.color).toBe('#c80000');
	});

	it('is half one color and half the other where the stretches meet', () => {
		const pieces = shadePieces([stretch(0, 200, 'easiest'), stretch(200, 400, 'hard')], PALETTE);

		// Either side of the shared point, a thirty-second of the fade from half and half:
		// 7.5/16 and 8.5/16 of the way from (0, 200, 0) to (200, 0, 0).
		expect(hexRgb(pieces[8]?.color ?? '')).toEqual({ red: 94, green: 106, blue: 0 });
		expect(hexRgb(pieces[9]?.color ?? '')).toEqual({ red: 106, green: 94, blue: 0 });
	});

	it('reaches a share of the shorter stretch into each side', () => {
		const pieces = shadePieces([stretch(0, 400, 'easy'), stretch(400, 480, 'harder')], PALETTE);

		expect(metersAt(pieces[1]?.coordinates[0])).toBeCloseTo(400 - 0.25 * 80, 2);
		expect(metersAt(pieces.at(-2)?.coordinates.at(-1))).toBeCloseTo(400 + 0.25 * 80, 2);
	});

	it('fades further between long stretches than between short ones', () => {
		const short = shadePieces([stretch(0, 100, 'easy'), stretch(100, 200, 'hard')], PALETTE);
		const long = shadePieces([stretch(0, 1000, 'easy'), stretch(1000, 2000, 'hard')], PALETTE);

		expect(100 - metersAt(short[1]?.coordinates[0])).toBeCloseTo(25, 2);
		expect(1000 - metersAt(long[1]?.coordinates[0])).toBeCloseTo(250, 2);
	});

	it('fades by distance along a line that bends, the shared point half and half', () => {
		// North, then a hairpin back south beside the way up, then north again.
		const meeting = at(1000);
		const hairpin: ShadedStretch = {
			shade: 'hard',
			coordinates: [
				meeting,
				at(1080),
				{ ...at(1080), longitude: ORIGIN.longitude + 0.001 },
				{ ...at(850), longitude: ORIGIN.longitude + 0.001 },
				{ ...at(850), longitude: ORIGIN.longitude + 0.002 },
				{ ...at(1500), longitude: ORIGIN.longitude + 0.002 }
			]
		};

		const pieces = shadePieces([stretch(0, 1000, 'easiest'), hairpin], PALETTE);

		const lengths = pieces.slice(1, -1).map((piece) => {
			let length = 0;
			piece.coordinates.slice(1).forEach((point, index) => {
				const previous = piece.coordinates[index];
				if (previous !== undefined) length += distanceMeters(previous, point);
			});
			return length;
		});
		const reach = 0.25 * 1000;
		expect(lengths).toHaveLength(16);
		for (const length of lengths) expect(length).toBeCloseTo(reach / 8, 6);
		expect(pieces[8]?.coordinates.at(-1)).toEqual(meeting);
	});

	it('does not fade stretches that do not meet, or meet in one shade', () => {
		const apart = shadePieces([stretch(0, 200, 'easy'), stretch(210, 400, 'hard')], PALETTE);
		const alike = shadePieces([stretch(0, 200, 'easy'), stretch(200, 400, 'easy')], PALETTE);

		expect(apart.map((piece) => piece.color)).toEqual(['#ffcc00', '#c80000']);
		expect(alike.map((piece) => piece.color)).toEqual(['#ffcc00', '#ffcc00']);
	});

	it('draws every piece once, in route order, each starting where the last ended', () => {
		const pieces = shadePieces(
			[stretch(0, 500, 'easiest'), stretch(500, 900, 'moderate'), stretch(900, 1600, 'hardest')],
			PALETTE
		);

		expect(pieces).toHaveLength(1 + 16 + 1 + 16 + 1);
		pieces.slice(1).forEach((piece, index) => {
			expect(metersAt(piece.coordinates[0])).toBeCloseTo(
				metersAt(pieces[index]?.coordinates.at(-1)),
				6
			);
		});
	});

	it('draws a stretch that starts on a point twice over, from that point', () => {
		const repeated = stretch(0, 200, 'hard');
		const coordinates = [at(0), ...repeated.coordinates];

		const [only] = shadePieces([{ ...repeated, coordinates }], PALETTE);

		expect(only?.coordinates.at(0)).toEqual(at(0));
		expect(only?.coordinates.at(-1)).toEqual(at(200));
	});

	it('draws nothing for a stretch with no length to draw', () => {
		expect(shadePieces([{ shade: 'easy', coordinates: [at(0)] }], PALETTE)).toEqual([]);
	});

	it('reads its palette from the design tokens', () => {
		const tokens: Record<string, string> = {
			'--route-shade-easiest': '#34c759',
			'--route-shade-easy': ' #fc0 ',
			'--route-shade-moderate': '#FF8D28',
			'--route-shade-hard': '#ff383c',
			'--route-shade-harder': '#800021',
			'--route-shade-hardest': '#141417'
		};

		const palette = shadePalette((name) => tokens[name] ?? '');

		expect(palette?.easiest).toEqual({ red: 52, green: 199, blue: 89 });
		expect(palette?.easy).toEqual({ red: 255, green: 204, blue: 0 });
		expect(palette?.moderate).toEqual({ red: 255, green: 141, blue: 40 });
		expect(palette?.hardest).toEqual({ red: 20, green: 20, blue: 23 });
	});

	it('has no palette when a token is missing or not written in hex', () => {
		expect(shadePalette(() => '')).toBeNull();
		expect(shadePalette((name) => (name.endsWith('hard') ? 'rgb(255 0 0)' : '#000'))).toBeNull();
		expect(hexRgb('red')).toBeNull();
		expect(hexRgb('#12345')).toBeNull();
	});
});
