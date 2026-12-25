//
// The contract with both apps: "openhikes.share", version 1. A shared hike
// is this document, and this header is its specification. Each app's encoder
// is written against it, and checked against the golden documents in
// `fixtures/`, which `scripts/share-fixtures.ts` writes and the suites here
// read.
//
// HOW IT TRAVELS FROM IOS
//
// - The app saves a record of type `HikeLink` in the public CloudKit
//   database of iCloud.tappium.com.OpenHikes, with one String field,
//   `document`: the JSON below, at most 512 KiB of UTF-8.
// - The type is added with `cktool import-schema`, never by a first save,
//   which would create it with every index. Grants: READ to "_world", CREATE
//   to "_icloud", WRITE to "_creator" (Stop Sharing) and to "reviewer"
//   (takedown). No index on any field, `___recordID` and `___createdBy`
//   included: the missing index is what keeps links unlisted.
// - The record name is the link id: exactly 22 characters of [0-9A-Za-z]
//   from a cryptographic random source (about 131 bits). Never `Hike.id`.
// - The link is https://openhikes.app/<record name>. Stop Sharing deletes
//   the record. A link is never edited in place; a changed hike gets a new
//   link.
//
// HOW IT TRAVELS FROM ANDROID
//
// - The app has no account to save a record with, so it makes a key for each
//   link: 32 bytes from a cryptographic random source, written as 64
//   lowercase hex digits. The link id is worked out from the key
//   (`src/worker/link-key.ts`), has the same 22 characters, and gives nothing
//   of the key away. The app keeps the key and shares only the link.
// - PUT https://openhikes.app/api/hikes/<link id> with the document as its
//   body, a `Content-Length`, and `Authorization: Bearer <key>` saves it: 201
//   once saved, 200 when this very document was there already.
// - DELETE of the same address with the same key is Stop Sharing: 204, also
//   for a link that was never saved. It is final. A save that arrives after
//   it is refused with 410, so an app that gave up waiting on a save can stop
//   the link and forget its key.
// - Refusals: 403 for a key that does not open the id, 409 when the link holds
//   another document, 411, 413 and 422 for a body with no length, too long or
//   no document, and 429 and 503 with a `Retry-After`.
//
// THE DOCUMENT
//
// A JSON object. Every key below is present, `null` where that is allowed.
// A reader ignores keys it does not know, and refuses any other format or
// version: a change to what a key means, or a new key a reader must
// understand, is a new version. A text is measured in characters as a reader
// sees them (grapheme clusters), after trimming what Swift's
// `.whitespacesAndNewlines` trims, and no more.
//
//   format      "openhikes.share"
//   version     1
//   title       1–128 characters after trimming
//   date        the hike's local calendar day, "YYYY-MM-DD", no time of day
//   kind        "walk" when the line carries times, "trail" when it does not
//               (drawn in the app, or a GPX file without times)
//   recorded    true when OpenHikes recorded it
//   sharedBy    null, or 1–64 characters the hiker typed
//   notes       null, or 1–4096 characters, only when the hiker opts in
//   tint        the line's color, "#RRGGBB"
//   line
//     points      the coordinates, by Google's encoded-polyline algorithm at
//                 six decimals (factor 1e6), latitude then longitude; 2 to
//                 150,000 points
//     elevations  null, or one height per point in decimeters, as an integer
//                 stream (below); the app fills gaps before encoding
//     seconds     null, or one time per point in whole seconds since the
//                 first point, never decreasing, as an integer stream; null
//                 for a trail, and when the hiker leaves times out
//     breaks      ascending indexes (1 to count − 1) of the points that start
//                 a new stretch after a pause
//   figures     the app's own figures for the line as sent, each a number or
//               null: distanceMeters, ascentMeters, descentMeters,
//               highestMeters, lowestMeters (these two may be negative),
//               durationSeconds and movingSeconds (null for a trail), and
//               estimatedSeconds (the DIN 33466 walking time, for a trail)
//   places      0–500 of { latitude, longitude, name (1–128 characters),
//               kind (1–32 characters: camp, caution, junction, parking,
//               shelter, summit, viewpoint or water; any other reads as a
//               plain pin), note (null, or 1–1024 characters) }
//
// An integer stream is one coordinate of the polyline algorithm on its own:
// each value as its difference from the one before (the first from zero),
// zig-zagged, in five-bit chunks (`polyline.ts`).
//
// The app works the figures out from the whole route. If the document comes
// to more than 512 KiB it thins the line (points, elevations, seconds and
// breaks together) until it fits. It leaves out the time of day, the
// non-pedestrian motion flags, raw and original routes and edit data, GPX
// author and keywords, and every identifier.
//

import { isCoordinate } from '#lib/general/geodesy.ts';
import {
	arrayAt,
	booleanAt,
	fail,
	numberAt,
	objectAt,
	optionalNumberAt,
	optionalTextAt,
	textAt,
	UnreadableDocument,
	type Fields
} from './document-fields.ts';
import type { RoutePoint } from './route.ts';
import { readLine, type ShareLine } from './share-line.ts';

const SHARE_FORMAT = 'openhikes.share';
const SHARE_VERSION = 1;
export const MAXIMUM_DOCUMENT_BYTES = 524_288;

/** What a link id is: a name one of the apps made, and nothing CloudKit made itself. */
const LINK_ID = /^[0-9A-Za-z]{22}$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TINT = /^#[0-9A-Fa-f]{6}$/;
const MAXIMUM_PLACES = 500;

type HikeKind = 'walk' | 'trail';

interface HikeFigures {
	readonly distanceMeters: number | null;
	readonly ascentMeters: number | null;
	readonly descentMeters: number | null;
	readonly highestMeters: number | null;
	readonly lowestMeters: number | null;
	readonly durationSeconds: number | null;
	readonly movingSeconds: number | null;
	readonly estimatedSeconds: number | null;
}

export interface SharedPlace {
	readonly latitude: number;
	readonly longitude: number;
	readonly name: string;
	readonly kind: string;
	readonly note: string | null;
}

/** What every document says about its hike, beyond the line. */
interface HikeDescription {
	readonly title: string;
	readonly date: string;
	readonly kind: HikeKind;
	readonly recorded: boolean;
	readonly sharedBy: string | null;
	readonly notes: string | null;
	readonly tint: string;
	readonly figures: HikeFigures;
	readonly places: readonly SharedPlace[];
}

/** A document as this reader understands it: only the keys of version 1, checked. */
export interface ShareDocument extends HikeDescription {
	readonly format: typeof SHARE_FORMAT;
	readonly version: typeof SHARE_VERSION;
	readonly line: ShareLine;
}

/** A shared hike as the viewer shows it: the document, with its line decoded. */
export interface SharedHike extends HikeDescription {
	readonly route: readonly RoutePoint[];
}

export type ReadOutcome =
	| { readonly ok: true; readonly document: ShareDocument; readonly hike: SharedHike }
	| { readonly ok: false; readonly reason: string };

/** Whether `text` can be a link id at all. Anything else is never looked up. */
export function isLinkId(text: string): boolean {
	return LINK_ID.test(text);
}

/** A document from its JSON text, which may be anything at all. */
export function parseShareDocument(text: string): ReadOutcome {
	// A UTF-8 encoding is never shorter than the UTF-16 it came from, so a
	// text too long in code units is refused before it is encoded.
	if (text.length > MAXIMUM_DOCUMENT_BYTES || utf8Length(text) > MAXIMUM_DOCUMENT_BYTES) {
		return { ok: false, reason: 'document is larger than 512 KiB' };
	}
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return { ok: false, reason: 'document is not JSON' };
	}
	return readShareDocument(value);
}

/** A document from parsed JSON, checked against every rule above. */
export function readShareDocument(value: unknown): ReadOutcome {
	try {
		return { ok: true, ...readChecked(value) };
	} catch (error) {
		if (error instanceof UnreadableDocument) return { ok: false, reason: error.message };
		throw error;
	}
}

function readChecked(value: unknown): { document: ShareDocument; hike: SharedHike } {
	const fields = objectAt(value, 'document');
	if (fields.format !== SHARE_FORMAT) fail('document.format', `is not "${SHARE_FORMAT}"`);
	if (fields.version !== SHARE_VERSION)
		fail('document.version', 'is not a version this reader knows');
	const kind = fields.kind;
	if (kind !== 'walk' && kind !== 'trail') fail('document.kind', 'is not "walk" or "trail"');

	const { line, route } = readLine(objectAt(fields.line, 'document.line'), 'document.line');
	if (kind === 'trail' && line.seconds !== null) fail('document.line.seconds', 'is set on a trail');

	const description: HikeDescription = {
		title: textAt(fields, 'title', 'document', { minimum: 1, maximum: 128 }),
		date: readDay(fields),
		kind,
		recorded: booleanAt(fields, 'recorded', 'document'),
		sharedBy: optionalTextAt(fields, 'sharedBy', 'document', { minimum: 1, maximum: 64 }),
		notes: optionalTextAt(fields, 'notes', 'document', { minimum: 1, maximum: 4096 }),
		tint: readTint(fields),
		figures: readFigures(objectAt(fields.figures, 'document.figures')),
		places: readPlaces(fields)
	};
	return {
		document: { format: SHARE_FORMAT, version: SHARE_VERSION, ...description, line },
		hike: { ...description, route }
	};
}

/** A calendar day that exists: 2026-02-30 is refused, as a typo would be. */
function readDay(fields: Fields): string {
	const text = fields.date;
	const parts = typeof text === 'string' ? DAY.exec(text) : null;
	if (parts === null) fail('document.date', 'is not YYYY-MM-DD');
	const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
	const date = new Date(Date.UTC(year, month - 1, day));
	if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
		fail('document.date', 'is not a day of the calendar');
	}
	return parts[0];
}

function readTint(fields: Fields): string {
	const tint = fields.tint;
	if (typeof tint !== 'string' || !TINT.test(tint)) fail('document.tint', 'is not #RRGGBB');
	return tint.toUpperCase();
}

function readFigures(fields: Fields): HikeFigures {
	const path = 'document.figures';
	const figure = (key: string) => optionalNumberAt(fields, key, path, 0);
	const height = (key: string) => optionalNumberAt(fields, key, path, -Infinity);
	return {
		distanceMeters: figure('distanceMeters'),
		ascentMeters: figure('ascentMeters'),
		descentMeters: figure('descentMeters'),
		highestMeters: height('highestMeters'),
		lowestMeters: height('lowestMeters'),
		durationSeconds: figure('durationSeconds'),
		movingSeconds: figure('movingSeconds'),
		estimatedSeconds: figure('estimatedSeconds')
	};
}

function readPlaces(fields: Fields): SharedPlace[] {
	const entries = arrayAt(fields, 'places', 'document');
	if (entries.length > MAXIMUM_PLACES) fail('document.places', 'has more than 500 places');
	return entries.map((entry, index) => {
		const path = `document.places[${String(index)}]`;
		const place = objectAt(entry, path);
		const latitude = numberAt(place, 'latitude', path, -90);
		const longitude = numberAt(place, 'longitude', path, -180);
		if (!isCoordinate(latitude, longitude)) fail(path, 'is off the globe');
		return {
			latitude,
			longitude,
			name: textAt(place, 'name', path, { minimum: 1, maximum: 128 }),
			kind: textAt(place, 'kind', path, { minimum: 1, maximum: 32 }),
			note: optionalTextAt(place, 'note', path, { minimum: 1, maximum: 1024 })
		};
	});
}

/** The bytes `text` takes in UTF-8, counted without encoding it. */
function utf8Length(text: string): number {
	let bytes = 0;
	for (const character of text) {
		const code = character.codePointAt(0) ?? 0;
		bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
	}
	return bytes;
}
