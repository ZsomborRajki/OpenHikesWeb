// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { domXmlParser } from '#lib/hikes/adapters/dom-xml-parser.ts';
import { readGpx } from '#lib/hikes/gpx/gpx-reader.ts';
import { readShareDocument } from '#lib/hikes/share-document.ts';
import { breakdownOf } from '#lib/routing/trail-breakdown.ts';
import { SURFACES, type TrailSurface } from '#lib/routing/trail-categories.ts';
import { split, join, checked, validHike } from './records.ts';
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

describe('Library records from the hike readers', () => {
	it('recognizes the earlier v2 outline of a line with a singleton before a pause', () => {
		const route = [
			{ latitude: 1, longitude: 1 },
			{ latitude: 1, longitude: 2, startsSegment: true },
			{ latitude: 1, longitude: 3 }
		];
		const hike = { ...walk(), route };
		const { summary, detail } = split(hike, '1', crypto.randomUUID());
		expect(summary.outline).toHaveLength(2);
		const pair = checked({ ...summary, outline: route }, detail);
		expect(pair && join(pair)).toEqual(hike);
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
