//
// Writes a line out as GPX 1.1, for whoever wants to take it into an app of
// their own, OpenHikes included: a shared hike, or a trail drawn here, which
// is how a trail made on the web reaches the app.
//
// The shape follows the iOS app's `GPXExport`: seven decimals of a degree,
// centimeters of height, a `<trkseg>` per unbroken piece of the line, and a
// `<wpt>` for each place. A shared hike's file has no `<time>`: the document
// carries the day and the seconds since the start, but never the time of
// day, and a time in the file would claim one. A line that knows when its
// seconds count from, a GPX file's being edited, has a `<time>` at every
// timed point, as the app writes one, so an edit of a recording is still a
// recording.
//

import type { TextFile } from '#lib/general/file-saver.ts';
import { isKnownPlaceKind } from '../hike-figures.ts';
import { routePieces, type RoutePoint } from '../route.ts';
import type { SharedHike, SharedPlace } from '../share-document.ts';

/**
 * What a file is written from: the fields of a shared hike it reads, which a
 * drawn trail has too, and for a line with a clock, the time its seconds
 * count from, in milliseconds since 1970.
 */
export type GpxTrack = Pick<SharedHike, 'title' | 'notes' | 'route' | 'places'> & {
	readonly startsAt?: number | null;
};

/** Named in the file, so a track that turns up in another app says where it came from. */
const GPX_CREATOR = 'OpenHikes Web';
const GPX_MIME_TYPE = 'application/gpx+xml';

/** About a centimeter on the ground, and fixed-point: `xsd:decimal` has no exponent. */
const COORDINATE_FRACTION_DIGITS = 7;
const EAST_ANTIMERIDIAN = (180).toFixed(COORDINATE_FRACTION_DIGITS);
const WEST_ANTIMERIDIAN = (-180).toFixed(COORDINATE_FRACTION_DIGITS);
const ELEVATION_FRACTION_DIGITS = 2;
const MAXIMUM_FILE_STEM_LENGTH = 64;
const MILLISECONDS_PER_SECOND = 1000;
const FALLBACK_FILE_STEM = 'Hike';

/** The track as a file to save. */
export function gpxFile(track: GpxTrack): TextFile {
	return { name: gpxFileName(track.title), mimeType: GPX_MIME_TYPE, contents: gpxDocument(track) };
}

export function gpxDocument(hike: GpxTrack): string {
	const name = xmlEscaped(hike.title);
	const startsAt = hike.startsAt ?? null;
	const segments = routePieces(hike.route).map(
		(piece) =>
			`    <trkseg>\n${piece.map((point) => trackPoint(point, startsAt)).join('')}    </trkseg>\n`
	);
	const description = hike.notes === null ? '' : `    <desc>${xmlEscaped(hike.notes)}</desc>\n`;
	return (
		'<?xml version="1.0" encoding="UTF-8"?>\n' +
		`<gpx version="1.1" creator="${xmlEscaped(GPX_CREATOR)}"` +
		' xmlns="http://www.topografix.com/GPX/1/1">\n' +
		'  <metadata>\n' +
		`    <name>${name}</name>\n` +
		description +
		'  </metadata>\n' +
		hike.places.map(waypoint).join('') +
		'  <trk>\n' +
		`    <name>${name}</name>\n` +
		segments.join('') +
		'  </trk>\n' +
		'</gpx>\n'
	);
}

/** A file name the title survives in: "Thumsee Loop.gpx". */
export function gpxFileName(title: string): string {
	const stem = Array.from(title, (character) =>
		isReservedInFileNames(character) ? '-' : character
	)
		.slice(0, MAXIMUM_FILE_STEM_LENGTH)
		.join('')
		// A leading dot would hide the file; a trailing one confuses Windows.
		.replace(/^[\s.]+|[\s.]+$/g, '');
	return `${stem === '' ? FALLBACK_FILE_STEM : stem}.gpx`;
}

/**
 * `text` made safe as element content or an attribute value. Characters XML
 * 1.0 cannot carry at all are dropped: a title pasted from elsewhere can hold
 * them, and a document with one in it is a document no parser reads back.
 */
export function xmlEscaped(text: string): string {
	let escaped = '';
	for (const character of text) {
		if (!isXmlCharacter(character)) continue;
		escaped += XML_ENTITIES[character] ?? character;
	}
	return escaped;
}

const XML_ENTITIES: Readonly<Record<string, string>> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&apos;'
};

function trackPoint(point: RoutePoint, startsAt: number | null): string {
	const time =
		startsAt === null || point.seconds === undefined ? null : timeOf(startsAt, point.seconds);
	if (point.elevation === undefined && time === null) return `      <trkpt ${position(point)}/>\n`;
	return (
		`      <trkpt ${position(point)}>\n` +
		// Every height reached here came out of a checked document or file: a finite number.
		(point.elevation === undefined
			? ''
			: `        <ele>${point.elevation.toFixed(ELEVATION_FRACTION_DIGITS)}</ele>\n`) +
		(time === null ? '' : `        <time>${time}</time>\n`) +
		'      </trkpt>\n'
	);
}

/** `seconds` after `startsAt` as ISO 8601 in UTC, to the millisecond, as the app writes a time. */
function timeOf(startsAt: number, seconds: number): string {
	return new Date(Math.round(startsAt + seconds * MILLISECONDS_PER_SECOND)).toISOString();
}

/**
 * A place as the app's `GPXExport` writes one, and its `GPXImport` reads it
 * back: a `<sym>` only for a place that is one of the app's own symbols,
 * named as the app names it ("Shelter", its `TrailPlaceSymbol` raw value,
 * which the app lowercased into the document's kind). A plain pin claims
 * nothing.
 */
function waypoint(place: SharedPlace): string {
	const note = place.note === null ? '' : `    <desc>${xmlEscaped(place.note)}</desc>\n`;
	const symbol = isKnownPlaceKind(place.kind)
		? `    <sym>${xmlEscaped(place.kind.charAt(0).toUpperCase() + place.kind.slice(1))}</sym>\n`
		: '';
	return (
		`  <wpt ${position(place)}>\n` +
		`    <name>${xmlEscaped(place.name)}</name>\n` +
		note +
		symbol +
		'  </wpt>\n'
	);
}

function position(point: { readonly latitude: number; readonly longitude: number }): string {
	return (
		`lat="${point.latitude.toFixed(COORDINATE_FRACTION_DIGITS)}"` +
		` lon="${gpxLongitude(point.longitude)}"`
	);
}

/**
 * GPX 1.1 takes a longitude from -180 up to, but not including, 180: the
 * antimeridian is written -180, however it was given or rounded. The iOS
 * app's `GPXExport.formattedLongitude`.
 */
function gpxLongitude(degrees: number): string {
	const inRange = degrees >= 180 ? degrees - 360 : degrees < -180 ? degrees + 360 : degrees;
	const written = inRange.toFixed(COORDINATE_FRACTION_DIGITS);
	return written === EAST_ANTIMERIDIAN ? WEST_ANTIMERIDIAN : written;
}

/** Tab, newline and carriage return are the only control characters XML 1.0 allows. */
function isXmlCharacter(character: string): boolean {
	const code = character.codePointAt(0) ?? 0;
	if (code < 0x20) return code === 0x9 || code === 0xa || code === 0xd;
	const isLoneSurrogate = code >= 0xd800 && code <= 0xdfff;
	return !isLoneSurrogate && code !== 0xfffe && code !== 0xffff;
}

/** Path separators, what Windows and iCloud Drive reject, and anything unprintable. */
function isReservedInFileNames(character: string): boolean {
	return '/\\:?%*|"<>'.includes(character) || (character.codePointAt(0) ?? 0) < 0x20;
}
