// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { domXmlParser } from '#lib/hikes/adapters/dom-xml-parser.ts';
import { readGpx } from '#lib/hikes/gpx/gpx-reader.ts';
import { readShareDocument } from '#lib/hikes/share-document.ts';
import { routePieces } from '#lib/hikes/route.ts';
import { breakdownOf } from '#lib/routing/trail-breakdown.ts';
import { SURFACES, type TrailSurface } from '#lib/routing/trail-categories.ts';
import { split, join, checked, upgradedSummary, validHike } from './records.ts';
import type { LibraryHike } from './hike-library.ts';

const source = JSON.parse(
	readFileSync('src/lib/hikes/fixtures/thumsee-walk.share.json', 'utf8')
) as Record<string, unknown>;
function walk(): LibraryHike {
	const read = readShareDocument(source);
	if (!read.ok) throw new Error(read.reason);
	return {
		...read.hike,
		id: 'lake',
		source: { kind: 'link', linkId: 'thumseeWalkFixture0001' },
		startsAt: null,
		analysis: null
	};
}
function roundTrip(hike: LibraryHike) {
	expect(validHike(hike)).toBe(true);
	const { summary, detail } = split(hike, '1', crypto.randomUUID());
	const pair = checked(summary, detail);
	expect(pair && join(pair)).toEqual(hike);
}

function separatedRoute(sizes: readonly number[]) {
	let index = 0;
	return sizes.flatMap((size, piece) =>
		Array.from({ length: size }, (_, i) => ({
			latitude: 1,
			longitude: index++ / 1000,
			...(piece > 0 && i === 0 ? { startsSegment: true } : {})
		}))
	);
}

describe('Library records from the hike readers', () => {
	it('projects isolated fixes and keeps the segment boundaries alongside full lines', () => {
		const route = separatedRoute([1, 2, 1, 4, 1]);
		const { summary } = split({ ...walk(), route }, '1', crypto.randomUUID());
		expect(summary.outline).toEqual(route);
	});
	it('samples isolated fixes with the spare slots after preserving line endpoints', () => {
		const route = separatedRoute([1, 1, ...Array<number>(47).fill(3), 1, 1]);
		const { summary } = split({ ...walk(), route }, '1', crypto.randomUUID());
		const lines = routePieces(route)
			.filter((piece) => piece.length > 1)
			.map((piece) => [piece[0], piece.at(-1)]);
		expect(summary.outline).toHaveLength(96);
		expect(routePieces(summary.outline)).toEqual([[route[0]], ...lines, [route.at(-1)]]);
	});
	it('uses the same line pairs when their endpoints fill the entire budget', () => {
		const route = separatedRoute([1, ...Array<number>(60).fill(3), 1]);
		const address = crypto.randomUUID();
		const { summary } = split({ ...walk(), route }, '1', address);
		const onlyLines = split({ ...walk(), route: route.slice(1, -1) }, '1', address);
		const pieces = routePieces(summary.outline);
		expect(pieces).toHaveLength(48);
		expect(pieces.every((piece) => piece.length === 2)).toBe(true);
		expect(summary.outline).toEqual(onlyLines.summary.outline);
		expect(summary.outline[0]?.longitude).toBe(route[1]?.longitude);
		expect(summary.outline.at(-1)).toEqual(route.at(-2));
	});
	it('validates and regenerates earlier outlines without changing the route or revision', () => {
		const route = [
			{ latitude: 1, longitude: 1, startsSegment: true },
			{ latitude: 1, longitude: 2, startsSegment: true },
			{ latitude: 1, longitude: 3 }
		];
		const hike = { ...walk(), route };
		const address = crypto.randomUUID();
		const { summary, detail } = split(hike, '1', address);
		const earlier = [
			{ latitude: 1, longitude: 2 },
			{ latitude: 1, longitude: 3 }
		];
		for (const outline of [route, earlier]) {
			expect(outline).not.toEqual(summary.outline);
			const pair = checked({ ...summary, outline }, detail);
			expect(pair?.summary).toEqual(summary);
			expect(pair && join(pair)).toEqual(hike);
		}
		const stored: Partial<typeof summary> = { ...summary, outline: earlier };
		Reflect.deleteProperty(stored, 'address');
		Reflect.deleteProperty(stored, 'notes');
		Reflect.deleteProperty(stored, 'outing');
		Reflect.deleteProperty(stored, 'placeNames');
		expect(upgradedSummary(stored, detail, address)).toEqual(summary);
	});
	it('preserves the small excess from summing surveyed shares', () => {
		const surface = breakdownOf(
			new Map<TrailSurface, number>([
				['paved', 1],
				['ground', 6],
				['rock', 23]
			]),
			SURFACES
		);
		expect(surface?.surveyedFraction).toBeGreaterThan(1);
		roundTrip({
			...walk(),
			analysis: { surface, surfaceRuns: [], difficulty: null, difficultyRuns: [] }
		});
	});
	it('loads earlier totals without guessing a surface at any particular distance', () => {
		const prior = { surface: null, difficulty: null, difficultyRuns: [] };
		const hike = { ...walk(), analysis: { ...prior, surfaceRuns: [] } };
		const { summary, detail } = split(hike, '1', crypto.randomUUID());
		const pair = checked(summary, { ...detail, analysis: prior });
		expect(pair && join(pair)).toEqual(hike);
		const { route, startsAt, recorded, figures, kind } = hike;
		const original = { route, startsAt, recorded, figures, kind, analysis: prior };
		const existing = checked(summary, { ...detail, original });
		expect(existing && join(existing).original).toEqual({ ...original, analysis: hike.analysis });
		const runs = [
			{ category: 'rock', end: 40 },
			{ category: 'gravel', end: 100 }
		];
		const stored = (surfaceRuns: unknown) => ({ ...detail, analysis: { ...prior, surfaceRuns } });
		expect(checked(summary, stored(runs))?.detail.analysis?.surfaceRuns).toEqual(runs);
		for (const bad of [
			runs.toReversed(),
			[{ category: 'paved', end: -1 }],
			null,
			[{ category: 'other', end: 20 }]
		])
			expect(() => checked(summary, stored(bad))).toThrow('unreadable');
	});
	it('keeps byte-order marks in a shared name and place and trims as the app does', () => {
		const places = source.places as Record<string, unknown>[];
		const read = readShareDocument({
			...source,
			title: '\u0085\uFEFF',
			sharedBy: '\uFEFF',
			places: [{ ...places[0], name: '\uFEFF' }]
		});
		if (!read.ok) throw new Error(read.reason);
		expect(read.hike.title).toBe('\uFEFF');
		roundTrip({
			...walk(),
			...read.hike
		});
		expect(validHike({ ...walk(), title: '\u0085' })).toBe(false);
	});
	it('keeps fractional GPX milliseconds and the provenance of an inferred detour', () => {
		const read = readGpx(
			`<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>
 <trkpt lat="47" lon="11"><time>2026-01-03T10:11:12.123456Z</time></trkpt>
 <trkpt lat="47.001" lon="11"><time>2026-01-03T10:11:20.654321Z</time></trkpt>
 </trkseg></trk></gpx>`,
			domXmlParser(DOMParser),
			{ now: Date.UTC(2026, 1, 1), offsetMinutesAt: () => 0 }
		);
		if (!read.ok || !read.lines[0]) throw new Error('Expected a line');
		const { route, startsAt } = read.lines[0];
		expect(startsAt).toBe(1767435072123.456);
		roundTrip({
			...walk(),
			startsAt,
			route: route.map((point, index) => (index ? { ...point, inferred: true } : point))
		});
	});
});
