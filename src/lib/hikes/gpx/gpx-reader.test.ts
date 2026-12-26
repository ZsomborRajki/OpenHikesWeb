// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { streamXmlParser } from '../adapters/stream-xml-parser.ts';
import { domXmlParser } from '../adapters/dom-xml-parser.ts';
import { parseShareDocument, type SharedHike } from '../share-document.ts';
import { parsedDocument } from './gpx-document.ts';
import type { GpxClock } from './gpx-points.ts';
import {
	MAXIMUM_GPX_BYTES,
	readGpx,
	type GpxLine,
	type GpxProblem,
	type GpxRead
} from './gpx-reader.ts';
import { gpxDocument } from './gpx-writer.ts';

const NOW = Date.UTC(2026, 11, 3, 12);
/** A device on UTC, which the suites read most files by. */
const ON_UTC: GpxClock = { now: NOW, offsetMinutesAt: () => 0 };
/** A device in Budapest in 2026: an hour ahead of UTC, and two from March 29 to October 25. */
const IN_BUDAPEST: GpxClock = {
	now: NOW,
	offsetMinutesAt: (instant) =>
		instant >= Date.UTC(2026, 2, 29, 1) && instant < Date.UTC(2026, 9, 25, 1) ? 120 : 60
};
const parseXmlWithDom = domXmlParser(DOMParser);

/** A file of the repository, read from its root: a browser suite has no module address to read from. */
function fixture(path: string): string {
	return readFileSync(join(process.cwd(), path), 'utf8');
}

function golden(name: string): SharedHike {
	const read = parseShareDocument(fixture(`src/lib/hikes/fixtures/${name}.share.json`));
	if (!read.ok) throw new Error(read.reason);
	return read.hike;
}
const GPX_1_1 = 'http://www.topografix.com/GPX/1/1';

/** `body` as the inside of a GPX 1.1 document. */
function gpx(body: string, namespace = GPX_1_1): string {
	return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" xmlns="${namespace}">${body}</gpx>`;
}

function read(text: string, clock = ON_UTC): GpxRead {
	const outcome = readGpx(text, parseXmlWithDom, clock);
	expect(readGpx(text, streamXmlParser, clock)).toEqual(outcome);
	return outcome;
}

function lines(text: string, clock = ON_UTC): readonly GpxLine[] {
	const outcome = read(text, clock);
	if (!outcome.ok) throw new Error(`The file was refused: ${outcome.problem}.`);
	return outcome.lines;
}

function only(text: string, clock = ON_UTC): GpxLine {
	const [line, ...rest] = lines(text, clock);
	if (line === undefined || rest.length > 0) throw new Error('The file should hold one line.');
	return line;
}

function point(latitude: number, longitude: number, inside = ''): string {
	return `<trkpt lat="${String(latitude)}" lon="${String(longitude)}">${inside}</trkpt>`;
}

function track(...segments: readonly (readonly string[])[]): string {
	return `<trk>${segments.map((points) => `<trkseg>${points.join('')}</trkseg>`).join('')}</trk>`;
}

const WALK = [point(47.6, 12.98), point(47.601, 12.98), point(47.602, 12.98)];

describe('a GPX file read', () => {
	it('is its track: its points, heights and times as seconds since the first, and its name', () => {
		const file = fixture('e2e/fixtures/thumsee-loop.gpx');

		const line = only(file);

		expect(line.name).toBe('Thumsee Loop');
		expect(line.route).toHaveLength(49);
		expect(line.route[0]).toEqual({
			latitude: 47.7165,
			longitude: 12.8661,
			elevation: 528,
			seconds: 0
		});
		expect(line.route[2]?.seconds).toBe(300);
		expect(line.startsAt).toBe(Date.parse('2026-06-12T07:30:00Z'));
		expect(line.places).toEqual([]);
	});

	it('starts a new stretch at each segment after the first, and keeps a point outside any segment', () => {
		const line = only(gpx(track(WALK.slice(0, 2), WALK.slice(2))));
		const loose = only(gpx(`<trk>${WALK.join('')}</trk>`));

		expect(line.route.map((at) => at.startsSegment ?? false)).toEqual([false, false, true]);
		expect(loose.route).toHaveLength(3);
	});

	it('reads the route when there is no track, and the waypoints when there is neither, as the line', () => {
		const route = `<rte><name>Planned</name>${WALK.join('').replaceAll('trkpt', 'rtept')}</rte>`;
		const waypoints = WALK.join('').replaceAll('trkpt', 'wpt');

		expect(only(gpx(route)).name).toBe('Planned');
		expect(only(gpx(route + waypoints)).places).toHaveLength(3);
		const fromWaypoints = only(gpx(waypoints));
		expect(fromWaypoints.route).toHaveLength(3);
		expect(fromWaypoints.places).toEqual([]);
		expect(only(gpx(track(WALK) + route)).name).toBeNull();
	});

	it('names a line by its track, or by the file, and describes it by the track, its comment, or the file', () => {
		const named = only(
			gpx(
				`<metadata><name>File</name><desc>About the file</desc></metadata><trk><name> Track </name><cmt>A comment</cmt><trkseg>${WALK.join('')}</trkseg></trk>`
			)
		);
		const unnamed = only(
			gpx(`<metadata><name>File</name><desc>About the file</desc></metadata>${track(WALK)}`)
		);
		const long = only(
			gpx(
				`<trk><name>${'n'.repeat(200)}</name><desc>${'d'.repeat(5000)}</desc><trkseg>${WALK.join('')}</trkseg></trk>`
			)
		);

		expect([named.name, named.notes]).toEqual(['Track', 'A comment']);
		expect([unnamed.name, unnamed.notes]).toEqual(['File', 'About the file']);
		expect([long.name?.length, long.notes?.length]).toEqual([128, 4096]);
	});

	it('leaves out what another namespace says, even in GPX’s own words', () => {
		const extension =
			'<extensions><g:track xmlns:g="urn:garmin"><g:trkpt lat="1" lon="1"/></g:track></extensions>';
		const line = only(gpx(`<trk><trkseg>${WALK.join('')}${extension}</trkseg></trk>`));
		const gpx10 = only(gpx(track(WALK), 'http://www.topografix.com/GPX/1/0'));

		expect(line.route).toHaveLength(3);
		expect(gpx10.route).toHaveLength(3);
	});

	it('drops a point the map cannot draw or a logger wrote for no fix, and a teleport in a recording', () => {
		const odd = [
			point(47.6, 12.98),
			point(0, 0),
			point(89, 12.98),
			'<trkpt lat="x" lon="12.98"/>',
			'<trkpt lon="12.98"/>',
			point(47.601, 12.98),
			point(10, 12.98),
			point(47.602, 12.98)
		];

		const recorded = only(gpx(track(odd)));
		const planned = only(gpx(`<rte>${odd.join('').replaceAll('trkpt', 'rtept')}</rte>`));

		expect(recorded.route.map((at) => at.latitude)).toEqual([47.6, 47.601, 47.602]);
		expect(planned.route.map((at) => at.latitude)).toEqual([47.6, 47.601, 10, 47.602]);
	});

	it('keeps a height the ground can have, and empties a placeholder', () => {
		const heights = [
			'<ele>500</ele>',
			'<ele>-9999</ele>',
			'<ele>nan</ele>',
			'<ele>510</ele>',
			'<ele>0</ele>',
			'<ele>520</ele>',
			'<ele>1e3</ele>'
		];
		const route = heights.map((height, index) => point(47.6 + index * 0.0001, 12.98, height));

		const line = only(gpx(track(route)));

		expect(line.route.map((at) => at.elevation)).toEqual([
			500,
			undefined,
			undefined,
			510,
			undefined,
			520,
			1000
		]);
	});

	it('reads a time with a zone, an offset, a fraction or none, and leaves one no hike was walked at', () => {
		const times = [
			'2026-06-12T07:30:00Z',
			'2026-06-12T09:31:00+02:00',
			'2026-06-12T07:32:00.5Z',
			'2026-06-12T07:33:00',
			'1970-01-01T00:00:00Z',
			'2026-12-31T00:00:00Z',
			'2026-02-30T07:34:00Z',
			'yesterday',
			'2026-06-12T05:35:00-0200'
		];
		const route = times.map((time, index) =>
			point(47.6 + index * 0.0001, 12.98, `<time>${time}</time>`)
		);

		const line = only(gpx(track(route)));

		expect(line.route.map((at) => at.seconds)).toEqual([
			0,
			60,
			120.5,
			180,
			undefined,
			undefined,
			undefined,
			undefined,
			300
		]);
	});

	it('reads a time with no zone on the device’s own clock, either side of a change of it', () => {
		const startOf = (time: string) =>
			only(
				gpx(track([point(47.6, 12.98, `<time>${time}</time>`), point(47.601, 12.98)])),
				IN_BUDAPEST
			).startsAt;

		expect(startOf('2026-07-12T08:00:00')).toBe(Date.UTC(2026, 6, 12, 6));
		expect(startOf('2026-07-12T08:00:00.250')).toBe(Date.UTC(2026, 6, 12, 6, 0, 0, 250));
		expect(startOf('2026-01-12T08:00:00')).toBe(Date.UTC(2026, 0, 12, 7));
		// Still summer time on the clock, though no longer in UTC.
		expect(startOf('2026-10-25T01:30:00')).toBe(Date.UTC(2026, 9, 24, 23, 30));
		expect(startOf('2026-07-12T08:00:00Z')).toBe(Date.UTC(2026, 6, 12, 8));
		expect(startOf('2026-07-12T08:00:00+01:00')).toBe(Date.UTC(2026, 6, 12, 7));
	});

	it('keeps every other waypoint as a place, as many as a document holds, and no photograph', () => {
		const places = [
			'<wpt lat="47.6" lon="12.98"><name>Hut</name><sym>SHELTER</sym><desc>Open in summer</desc></wpt>',
			'<wpt lat="47.61" lon="12.98"><sym>Water</sym></wpt>',
			'<wpt lat="47.62" lon="12.98"/>',
			'<wpt lat="47.63" lon="12.98"><sym>Photo</sym><time>2026-06-12T07:30:00Z</time></wpt>',
			'<wpt lat="47.64" lon="12.98"><name>photo</name></wpt>',
			'<wpt lat="91" lon="12.98"><name>Off the map</name></wpt>'
		];
		const many = Array.from(
			{ length: 501 },
			(_, index) => `<wpt lat="47.6" lon="${String(12 + index / 1000)}"/>`
		);

		const line = only(gpx(places.join('') + track(WALK)));

		expect(line.places).toEqual([
			{ latitude: 47.6, longitude: 12.98, name: 'Hut', kind: 'shelter', note: 'Open in summer' },
			{
				latitude: 47.61,
				longitude: 12.98,
				unnamed: true,
				name: 'Water',
				kind: 'water',
				note: null
			},
			{ latitude: 47.62, longitude: 12.98, unnamed: true, name: 'Place', kind: 'place', note: null }
		]);
		expect(only(gpx(many.join('') + track(WALK))).places).toHaveLength(500);
	});

	it('is a line a track of a file of several, each with its own words and the places on it', () => {
		const east = [point(47.6, 13), point(47.601, 13), point(47.602, 13)];
		const file = gpx(
			'<metadata><name>Two days</name></metadata>' +
				'<wpt lat="47.6015" lon="12.98002"><name>On the first</name></wpt>' +
				'<wpt lat="47.6015" lon="13.0001"><name>On the second</name></wpt>' +
				'<wpt lat="47.5" lon="12.5"><name>On neither</name></wpt>' +
				`<trk><name>Day one</name><trkseg>${WALK.join('')}</trkseg></trk>` +
				`<trk><name>Day two</name><trkseg>${east.join('')}</trkseg></trk>` +
				`<trk><trkseg>${point(47, 13)}</trkseg></trk>`
		);

		const [first, second, ...rest] = lines(file);

		expect(rest).toEqual([]);
		expect([first?.name, second?.name]).toEqual(['Day one', 'Day two']);
		expect(first?.places.map((place) => place.name)).toEqual(['On the first']);
		expect(second?.places.map((place) => place.name)).toEqual(['On the second']);
	});

	it('gives a place on the join between two segments to no track, and one on a lone fix to its track', () => {
		const file = gpx(
			'<wpt lat="47.6015" lon="12.99"><name>On the join</name></wpt>' +
				'<wpt lat="47.7" lon="12.98"><name>On the lone fix</name></wpt>' +
				track([point(47.6, 12.98), point(47.601, 12.98)], [point(47.602, 13), point(47.603, 13)]) +
				track(
					[point(47.6, 14), point(47.601, 14)],
					[point(47.7, 12.98)],
					[point(47.8, 14), point(47.801, 14)]
				)
		);

		const [first, second] = lines(file);

		expect(first?.places).toEqual([]);
		expect(second?.places.map((place) => place.name)).toEqual(['On the lone fix']);
	});

	it.each<[string, () => string, GpxProblem]>([
		['broken XML', () => '<gpx><trk>', 'unreadable'],
		['nothing', () => '', 'unreadable'],
		['a web page', () => '<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>', 'notGpx'],
		['a file with no point', () => gpx('<metadata><name>Nothing</name></metadata>'), 'noTrack'],
		['a file with no point on the map', () => gpx(track([point(0, 0), point(89, 0)])), 'noTrack'],
		['a file of one point', () => gpx(track([point(47.6, 12.98)])), 'tooShort'],
		[
			'a file of 51 tracks',
			() => gpx(Array.from({ length: 51 }, () => track(WALK)).join('')),
			'tooLarge'
		],
		['a file past 32 MiB', () => ' '.repeat(MAXIMUM_GPX_BYTES + 1), 'tooLarge'],
		['a file past 32 MiB of UTF-8', () => 'é'.repeat(MAXIMUM_GPX_BYTES / 2 + 1), 'tooLarge']
	])('says %s is no line', (_, file, problem) => {
		expect(read(file())).toEqual({ ok: false, problem });
	});

	it('refuses external declarations, malformed namespaces and excessive nesting in the worker', () => {
		for (const bad of [
			'<!DOCTYPE gpx SYSTEM "https://example.invalid/ext"><gpx/>',
			'<gpx><ext:trkpt/></gpx>',
			'<gpx xmlns:p=""/>'
		]) {
			expect(streamXmlParser(bad, 5)).toEqual({ ok: false, problem: 'unreadable' });
		}
		const large = { ok: false, problem: 'tooLarge' };
		expect(streamXmlParser('<gpx>'.repeat(5000), 5)).toEqual(large);
		expect(streamXmlParser(gpx(track(WALK)), 2)).toEqual(large);
		expect(streamXmlParser(gpx('<rte/>'.repeat(6)), 5)).toEqual(large);
		expect(only(gpx('<trk><name>A<![CDATA[<]]>B</name>' + WALK.join('') + '</trk>')).name).toBe(
			'A<B'
		);
	});

	it('gives up on a document past its points', () => {
		const root = parseXmlWithDom(gpx(track(WALK) + WALK.join('').replaceAll('trkpt', 'wpt')));
		if (root === null) throw new Error('The file is well formed.');

		expect(parsedDocument(root, 5)).toEqual({ ok: false, problem: 'tooLarge' });
		expect(parsedDocument(root, 6).ok).toBe(true);
	});

	it('reads back the line, the places and the words a shared hike was written with', () => {
		for (const hike of [golden('thumsee-walk'), golden('drawn-trail')]) {
			const line = only(gpxDocument(hike));

			expect(line.name).toBe(hike.title);
			expect(line.notes).toBe(hike.notes);
			expect(line.route).toEqual(
				hike.route.map((at) =>
					Object.fromEntries(Object.entries(at).filter(([key]) => key !== 'seconds'))
				)
			);
			expect(line.places).toEqual(hike.places);
		}
	});

	it('keeps a height down to 500 m below the sea, and a summit a sparse route climbs steeply to', () => {
		const low = only(
			gpx(track([point(47.6, 12.98, '<ele>-600</ele>'), point(47.601, 12.98, '<ele>-400</ele>')]))
		);
		const stops = [
			['47.6', '1000'],
			['47.609', '1500'],
			['47.618', '1000']
		].map(
			([latitude, height]) =>
				`<rtept lat="${latitude ?? ''}" lon="12.98"><ele>${height ?? ''}</ele></rtept>`
		);
		const summit = only(gpx(`<rte>${stops.join('')}</rte>`));

		expect(low.route.map((at) => at.elevation)).toEqual([undefined, -400]);
		expect(summit.route.map((at) => at.elevation)).toEqual([1000, 1500, 1000]);
	});

	it('holds a place’s note to what a document carries', () => {
		const place = `<wpt lat="47.6" lon="12.98"><desc>${'n'.repeat(2000)}</desc></wpt>`;

		expect(only(gpx(place + track(WALK))).places[0]?.note).toHaveLength(1024);
	});

	it('ends a track’s run where another track opens inside it', () => {
		const nested = `<trk><trkseg>${WALK.join('')}<trk>${WALK.join('')}</trk></trkseg></trk>`;

		expect(lines(gpx(nested))).toHaveLength(2);
	});
});
