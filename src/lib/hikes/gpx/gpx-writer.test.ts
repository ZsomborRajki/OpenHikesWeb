import { describe, expect, it } from 'vitest';
import { aHike } from '../hike.fixtures.ts';
import { gpxDocument, gpxFile, gpxFileName, xmlEscaped } from './gpx-writer.ts';

describe('gpx writer', () => {
	it('writes a point with its height, and no time of day', () => {
		const document = gpxDocument(
			aHike({ route: [{ latitude: 47.7165, longitude: 12.852, elevation: 528.4, seconds: 60 }] })
		);

		expect(document).toContain(
			'      <trkpt lat="47.7165000" lon="12.8520000">\n' +
				'        <ele>528.40</ele>\n' +
				'      </trkpt>\n'
		);
		expect(document).not.toContain('<time>');
	});

	it('writes the time of each timed point of a line that knows when its seconds count from', () => {
		const document = gpxDocument({
			...aHike({
				route: [
					{ latitude: 47.7165, longitude: 12.852, seconds: 0 },
					{ latitude: 47.7166, longitude: 12.852, elevation: 530, seconds: 90.123 },
					{ latitude: 47.7167, longitude: 12.852 }
				]
			}),
			startsAt: Date.parse('2026-06-12T07:30:00Z')
		});

		expect(document).toContain(
			'      <trkpt lat="47.7165000" lon="12.8520000">\n' +
				'        <time>2026-06-12T07:30:00.000Z</time>\n' +
				'      </trkpt>\n' +
				'      <trkpt lat="47.7166000" lon="12.8520000">\n' +
				'        <ele>530.00</ele>\n' +
				'        <time>2026-06-12T07:31:30.123Z</time>\n' +
				'      </trkpt>\n' +
				'      <trkpt lat="47.7167000" lon="12.8520000"/>\n'
		);
	});

	it('closes a point with no height on its own tag', () => {
		const document = gpxDocument(aHike({ route: [{ latitude: 1, longitude: 2 }] }));

		expect(document).toContain('      <trkpt lat="1.0000000" lon="2.0000000"/>\n');
	});

	it.each([
		[180, '-180.0000000'],
		[179.99999996, '-180.0000000'],
		[-180, '-180.0000000'],
		[180.25, '-179.7500000'],
		[-180.25, '179.7500000'],
		[179.9999999, '179.9999999']
	])('writes a longitude of %s as GPX takes it, under 180: %s', (longitude, written) => {
		const document = gpxDocument(
			aHike({
				route: [{ latitude: -16.8, longitude }],
				places: [{ latitude: -16.8, longitude, name: 'Meridian', kind: 'viewpoint', note: null }]
			})
		);

		expect(document).toContain(`<trkpt lat="-16.8000000" lon="${written}"/>`);
		expect(document).toContain(`<wpt lat="-16.8000000" lon="${written}">`);
	});

	it('names the file and the track for the hike, escaped, with its notes', () => {
		const document = gpxDocument(aHike({ title: 'Ben & Jerry’s <Ridge>', notes: 'Wet & windy' }));

		expect(document).toContain(
			'  <metadata>\n' +
				'    <name>Ben &amp; Jerry’s &lt;Ridge&gt;</name>\n' +
				'    <desc>Wet &amp; windy</desc>\n' +
				'  </metadata>\n'
		);
		expect(document).toContain('  <trk>\n    <name>Ben &amp; Jerry’s &lt;Ridge&gt;</name>\n');
	});

	it('writes no description for a hike without notes', () => {
		expect(gpxDocument(aHike({ notes: null, places: [] }))).not.toContain('<desc>');
	});

	it('writes each place as a waypoint before the track, with the app’s symbol where it has one', () => {
		const document = gpxDocument(
			aHike({
				places: [
					{
						latitude: 47.5,
						longitude: 12.9,
						name: 'Hut <1>',
						kind: 'shelter',
						note: 'Open & warm'
					},
					{ latitude: 47.6, longitude: 13, name: 'Top', kind: 'summit', note: null },
					{ latitude: 47.7, longitude: 13.1, name: 'Here', kind: 'place', note: null },
					{ latitude: 47.8, longitude: 13.2, name: 'Odd', kind: 'constructor', note: null }
				]
			})
		);

		expect(document).toContain(
			'  <wpt lat="47.5000000" lon="12.9000000">\n' +
				'    <name>Hut &lt;1&gt;</name>\n' +
				'    <desc>Open &amp; warm</desc>\n' +
				'    <sym>Shelter</sym>\n' +
				'  </wpt>\n' +
				'  <wpt lat="47.6000000" lon="13.0000000">\n' +
				'    <name>Top</name>\n' +
				'    <sym>Summit</sym>\n' +
				'  </wpt>\n' +
				'  <wpt lat="47.7000000" lon="13.1000000">\n' +
				'    <name>Here</name>\n' +
				'  </wpt>\n' +
				'  <wpt lat="47.8000000" lon="13.2000000">\n' +
				'    <name>Odd</name>\n' +
				'  </wpt>\n' +
				'  <trk>\n'
		);
		expect(document).not.toContain('<type>');
	});

	it('writes a segment for each stretch between pauses', () => {
		const document = gpxDocument(
			aHike({
				route: [
					{ latitude: 0, longitude: 0 },
					{ latitude: 0, longitude: 1 },
					{ latitude: 0, longitude: 2, startsSegment: true },
					{ latitude: 0, longitude: 3 }
				]
			})
		);

		expect(document.match(/<trkseg>/g)).toHaveLength(2);
	});

	it('escapes the five characters XML reserves', () => {
		expect(xmlEscaped(`<a href="x">Tom & Jerry's</a>`)).toBe(
			'&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&apos;s&lt;/a&gt;'
		);
	});

	it('drops the characters XML cannot carry, and keeps the ones it can', () => {
		expect(xmlEscaped('a\u0000b\u0008c\td\ne￾f\uD800g🏔')).toBe('abc\td\nefg🏔');
	});

	it.each([
		['Thumsee Loop', 'Thumsee Loop.gpx'],
		['Up/Down: the "long" way?', 'Up-Down- the -long- way-.gpx'],
		['  .hidden.  ', 'hidden.gpx'],
		['...', 'Hike.gpx'],
		['x'.repeat(100), `${'x'.repeat(64)}.gpx`]
	])('names the file for the title %j', (title, expected) => {
		expect(gpxFileName(title)).toBe(expected);
	});

	it('writes a line drawn here, which has nothing of a shared hike but its line and its name', () => {
		const file = gpxFile({
			title: 'Trail, Dec 3, 2026, 4:05 PM',
			notes: null,
			route: [
				{ latitude: 47.73, longitude: 12.95, elevation: 652 },
				{ latitude: 47.7303, longitude: 12.95 }
			],
			places: []
		});

		expect(file.name).toBe('Trail, Dec 3, 2026, 4-05 PM.gpx');
		expect(file.contents).toContain(
			'<trkpt lat="47.7300000" lon="12.9500000">\n        <ele>652.00</ele>'
		);
		expect(file.contents).toContain('<trkpt lat="47.7303000" lon="12.9500000"/>');
		expect(file.contents.match(/<trkseg>/g)).toHaveLength(1);
		expect(file.contents).not.toContain('<wpt');
	});

	it('hands over the document as a GPX file', () => {
		const hike = aHike();

		expect(gpxFile(hike)).toEqual({
			name: 'Thumsee Loop.gpx',
			mimeType: 'application/gpx+xml',
			contents: gpxDocument(hike)
		});
	});
});
