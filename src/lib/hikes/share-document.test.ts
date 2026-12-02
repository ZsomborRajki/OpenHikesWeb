import { describe, expect, it } from 'vitest';
import { documentFrom, TRAIL_TEXT, WALK_TEXT } from './hike.fixtures.ts';
import { COORDINATE_FACTOR, encodeCoordinates, encodeIntegers } from './polyline.ts';
import {
	isLinkId,
	MAXIMUM_DOCUMENT_BYTES,
	parseShareDocument,
	readShareDocument
} from './share-document.ts';

type Document = Record<string, unknown>;
type Line = Record<string, unknown>;

/** The golden walk with `change` made to it, as the reader reads it. */
function walkWith(
	change: (document: Document, line: Line) => void
): ReturnType<typeof readShareDocument> {
	const document = documentFrom(WALK_TEXT);
	change(document, document.line as Line);
	return readShareDocument(document);
}

function reasonFor(change: (document: Document, line: Line) => void): string {
	const read = walkWith(change);
	if (read.ok) throw new Error('The document was read, and should not have been.');
	return read.reason;
}

function firstPlace(document: Document): Document {
	const [place] = document.places as Document[];
	if (place === undefined) throw new Error('The golden walk has places.');
	return place;
}

const TWO_POINTS = encodeCoordinates(
	[
		{ latitude: 47, longitude: 12 },
		{ latitude: 47.001, longitude: 12.001 }
	],
	COORDINATE_FACTOR
);

describe('share document', () => {
	it('reads the golden walk', () => {
		const read = parseShareDocument(WALK_TEXT);
		if (!read.ok) throw new Error(read.reason);
		const { hike } = read;

		expect(hike).toMatchObject({
			title: 'Thumsee Loop',
			date: '2026-06-12',
			kind: 'walk',
			recorded: true,
			sharedBy: 'Anna',
			tint: '#1B7F3B',
			figures: { durationSeconds: 7800, movingSeconds: 7200, estimatedSeconds: null }
		});
		expect(hike.route).toHaveLength(49);
		expect(hike.route[0]).toEqual({
			latitude: 47.7165,
			longitude: 12.8661,
			elevation: 528,
			seconds: 0
		});
		expect(hike.route[25]).toMatchObject({ seconds: 4350, startsSegment: true });
		expect(hike.route.filter((point) => point.startsSegment === true)).toHaveLength(1);
		expect(hike.places.map((place) => place.kind)).toEqual(['viewpoint', 'parking']);
	});

	it('reads the golden trail, which has heights and no times', () => {
		const read = parseShareDocument(TRAIL_TEXT);
		if (!read.ok) throw new Error(read.reason);

		expect(read.hike.kind).toBe('trail');
		expect(read.hike.route.every((point) => point.seconds === undefined)).toBe(true);
		expect(read.hike.route.at(-1)?.elevation).toBe(1420);
		expect(read.hike.figures.estimatedSeconds).toBe(8580);
	});

	it('writes back only what version 1 knows, which reads as the same hike', () => {
		const document = documentFrom(WALK_TEXT);
		document.addedLater = 'a key a newer app writes';
		(document.line as Line).addedLater = true;

		const read = readShareDocument(document);
		if (!read.ok) throw new Error(read.reason);
		const again = parseShareDocument(JSON.stringify(read.document));

		expect(JSON.stringify(read.document)).not.toContain('addedLater');
		expect(again.ok && again.hike).toEqual(read.hike);
	});

	it('trims text, and writes a tint in capitals', () => {
		const read = walkWith((document) => {
			document.title = '  Thumsee Loop \n';
			document.tint = '#1b7f3b';
		});

		expect(read.ok && [read.hike.title, read.hike.tint]).toEqual(['Thumsee Loop', '#1B7F3B']);
	});

	it('trims what the app trims, and keeps what it keeps: a byte-order mark is a character', () => {
		const read = walkWith((document) => {
			document.title = ' \u0085Thumsee Loop ';
			firstPlace(document).name = '﻿';
		});

		expect(read.ok && read.hike.title).toBe('Thumsee Loop');
		expect(read.ok && read.hike.places[0]?.name).toBe('﻿');
	});

	it('takes null for every figure, and a height below the sea', () => {
		const read = walkWith((document) => {
			const figures = document.figures as Record<string, unknown>;
			for (const key of Object.keys(figures)) figures[key] = null;
			figures.lowestMeters = -85;
		});

		expect(read.ok && read.hike.figures.lowestMeters).toBe(-85);
	});

	it('counts a title in characters as a reader sees them', () => {
		const family = '👨‍👩‍👧';

		expect(walkWith((document) => (document.title = family.repeat(128))).ok).toBe(true);
		expect(walkWith((document) => (document.title = family.repeat(129))).ok).toBe(false);
	});

	it('takes a hike with no places and no sender', () => {
		const read = walkWith((document) => {
			document.places = [];
			document.sharedBy = null;
			document.notes = null;
		});

		expect(read.ok && [read.hike.places, read.hike.sharedBy, read.hike.notes]).toEqual([
			[],
			null,
			null
		]);
	});

	it.each<[string, (document: Document, line: Line) => void, string]>([
		['another format', (document) => (document.format = 'gpx'), 'document.format'],
		['a newer version', (document) => (document.version = 2), 'document.version'],
		['another kind', (document) => (document.kind = 'run'), 'document.kind'],
		['no title', (document) => delete document.title, 'document.title is not a string'],
		['a blank title', (document) => (document.title = '   '), 'document.title is not 1–128'],
		[
			'a long title',
			(document) => (document.title = 'x'.repeat(129)),
			'document.title is not 1–128'
		],
		[
			'a day with a time',
			(document) => (document.date = '2026-06-12T10:00'),
			'document.date is not YYYY-MM-DD'
		],
		[
			'a day that is no day',
			(document) => (document.date = '2026-02-30'),
			'document.date is not a day'
		],
		[
			'a number for a day',
			(document) => (document.date = 20260612),
			'document.date is not YYYY-MM-DD'
		],
		['recorded as text', (document) => (document.recorded = 'yes'), 'document.recorded'],
		['no sender key', (document) => delete document.sharedBy, 'document.sharedBy is missing'],
		['a long sender', (document) => (document.sharedBy = 'x'.repeat(65)), 'document.sharedBy'],
		['long notes', (document) => (document.notes = 'x'.repeat(4097)), 'document.notes'],
		['a named tint', (document) => (document.tint = 'green'), 'document.tint'],
		['a short tint', (document) => (document.tint = '#12345'), 'document.tint'],
		['no line', (document) => delete document.line, 'document.line is not an object'],
		[
			'points that are not text',
			(_, line) => (line.points = 12),
			'document.line.points is not a string'
		],
		[
			'points that are no polyline',
			(_, line) => (line.points = ' '),
			'document.line.points is not a polyline'
		],
		[
			'one point',
			(_, line) =>
				(line.points = encodeCoordinates([{ latitude: 1, longitude: 2 }], COORDINATE_FACTOR)),
			'fewer than two'
		],
		[
			'a point off the globe',
			(_, line) =>
				(line.points = encodeCoordinates(
					[
						{ latitude: 91, longitude: 0 },
						{ latitude: 0, longitude: 0 }
					],
					COORDINATE_FACTOR
				)),
			'off the globe'
		],
		[
			'no elevations key',
			(_, line) => delete line.elevations,
			'document.line.elevations is missing'
		],
		[
			'elevations that are no stream',
			(_, line) => (line.elevations = ' '),
			'document.line.elevations is not an integer stream'
		],
		[
			'too few elevations',
			(_, line) => (line.elevations = encodeIntegers([5280])),
			'is shorter than the line'
		],
		[
			'too many elevations',
			(_, line) => (line.elevations = encodeIntegers(Array.from({ length: 50 }, () => 5280))),
			'longer than the line'
		],
		[
			'a height above Everest',
			(_, line) => (line.elevations = encodeIntegers(Array.from({ length: 49 }, () => 100_001))),
			'no place on Earth'
		],
		[
			'a height below the Dead Sea',
			(_, line) => (line.elevations = encodeIntegers(Array.from({ length: 49 }, () => -10_001))),
			'no place on Earth'
		],
		[
			'times that run backwards',
			(_, line) =>
				(line.seconds = encodeIntegers(Array.from({ length: 49 }, (_, index) => 49 - index))),
			'runs backwards'
		],
		[
			'times that start before zero',
			(_, line) => (line.seconds = encodeIntegers(Array.from({ length: 49 }, () => -1))),
			'starts before zero'
		],
		[
			'times on a trail',
			(document) => (document.kind = 'trail'),
			'document.line.seconds is set on a trail'
		],
		[
			'breaks that are not a list',
			(_, line) => (line.breaks = 25),
			'document.line.breaks is not an array'
		],
		['a break that is no whole number', (_, line) => (line.breaks = [2.5]), 'not a whole number'],
		[
			'a break on the first point',
			(_, line) => (line.breaks = [0]),
			'not ascending within the line'
		],
		[
			'a break past the last point',
			(_, line) => (line.breaks = [49]),
			'not ascending within the line'
		],
		['breaks out of order', (_, line) => (line.breaks = [30, 25]), 'not ascending within the line'],
		['no figures', (document) => (document.figures = null), 'document.figures is not an object'],
		[
			'a figure missing',
			(document) => delete (document.figures as Document).ascentMeters,
			'document.figures.ascentMeters is missing'
		],
		[
			'a figure as text',
			(document) => ((document.figures as Document).ascentMeters = '202'),
			'document.figures.ascentMeters is not a number'
		],
		[
			'a negative distance',
			(document) => ((document.figures as Document).distanceMeters = -1),
			'document.figures.distanceMeters is below 0'
		],
		[
			'places that are not a list',
			(document) => (document.places = {}),
			'document.places is not an array'
		],
		[
			'more than 500 places',
			(document) =>
				(document.places = Array.from({ length: 501 }, () => ({
					latitude: 47,
					longitude: 12,
					name: 'Bench',
					kind: 'viewpoint',
					note: null
				}))),
			'more than 500 places'
		],
		[
			'a place that is no object',
			(document) => (document.places = ['Bench']),
			'document.places[0] is not an object'
		],
		[
			'a place off the globe',
			(document) =>
				((document.places as Document[])[0] = {
					latitude: 47,
					longitude: 200,
					name: 'x',
					kind: 'x',
					note: null
				}),
			'document.places[0] is off the globe'
		],
		[
			'a place with a long kind',
			(document) => (firstPlace(document).kind = 'x'.repeat(33)),
			'document.places[0].kind'
		],
		[
			'a place with an empty note',
			(document) => (firstPlace(document).note = ''),
			'document.places[0].note'
		]
	])('refuses %s', (_, change, reason) => {
		expect(reasonFor(change)).toContain(reason);
	});

	it.each([null, 'a hike', 7, []])('refuses %j as a document', (value) => {
		expect(readShareDocument(value)).toEqual({ ok: false, reason: 'document is not an object' });
	});

	it('refuses text that is not JSON', () => {
		expect(parseShareDocument('{"format":')).toEqual({ ok: false, reason: 'document is not JSON' });
	});

	it('refuses a document larger than 512 KiB, counted in UTF-8', () => {
		const tooLong = 'x'.repeat(MAXIMUM_DOCUMENT_BYTES + 1);
		// A third as many characters, each three bytes: short in UTF-16, too long in UTF-8.
		const tooWide = '€'.repeat(Math.ceil(MAXIMUM_DOCUMENT_BYTES / 3) + 1);
		const tooLarge = { ok: false, reason: 'document is larger than 512 KiB' };

		expect(parseShareDocument(tooLong)).toEqual(tooLarge);
		expect(parseShareDocument(tooWide)).toEqual(tooLarge);
		expect(parseShareDocument(`"${'🏔'.repeat(10)}"`).ok).toBe(false);
	});

	it('reads a smallest possible line', () => {
		const read = walkWith((document, line) => {
			document.kind = 'trail';
			line.points = TWO_POINTS;
			line.elevations = null;
			line.seconds = null;
			line.breaks = [];
		});

		expect(read.ok && read.hike.route).toEqual([
			{ latitude: 47, longitude: 12 },
			{ latitude: 47.001, longitude: 12.001 }
		]);
	});

	it('lets an error that is not about the document through', () => {
		const document = documentFrom(WALK_TEXT);
		Object.defineProperty(document, 'title', {
			get() {
				throw new TypeError('a getter that fails');
			}
		});

		expect(() => readShareDocument(document)).toThrow(TypeError);
	});

	it.each([
		['AbCdEfGhIjKlMnOpQrStUv', true],
		['0123456789abcdefghijkl', true],
		['AbCdEfGhIjKlMnOpQrStU', false],
		['AbCdEfGhIjKlMnOpQrStUvW', false],
		['AbCdEfGhIjKlMnOpQrSt-v', false],
		['6F9619FF-8B86-D011-B42D-00C04FC964FF', false]
	])('takes %j for a link id: %s', (text, expected) => {
		expect(isLinkId(text)).toBe(expected);
	});
});
