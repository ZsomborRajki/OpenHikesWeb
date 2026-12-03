//
// A drawing in a link: the fragment of the trail maker's address, which is
// the whole of where a drawing is kept. The site keeps nothing, so a reload
// keeps the drawing because the address does, and a drawing is sent to
// someone by sending its address. The fragment never reaches the server.
//
// THE FORMAT
//
//   <version> "." <flags> "." <stops>
//
//   version   "1"
//   flags     none, or some of these, once each and in this order:
//               "l"  the route comes back to its first stop: a loop, of 3 or more stops
//               "s"  straight: Follow Paths is off
//               "o"  the start is open: the one stop is the destination
//   stops     the stops' coordinates by Google's encoded-polyline algorithm
//             at six decimals (factor 1e6), latitude then longitude, as the
//             share document's line (`hikes/polyline.ts`), but with each
//             six-bit chunk written as the base64url digit of its value
//             (A–Z, a–z, 0–9, "-", "_") instead of as the character 63
//             above it; at most 500 stops
//
// An empty drawing is no fragment at all. A hundred stops a kilometer apart
// take about 600 characters, and ten kilometers apart under 800, and every
// character of a link is one that no address bar, messenger or mail client
// escapes or cuts a link at, which the polyline's own characters (`\`,
// `` ` ``, `|`, `{`…) are not.
//
// Only the stops are kept: the legs are asked of the router again, which
// answers what it answered before, and a name or a height is looked up
// again. A way picked among the router's is not kept: the address would
// carry its whole shape.
//
// A fragment is text a stranger may have written, so reading one never
// throws: what cannot be read is an empty drawing and a reason.
//

import { isCoordinate, type Coordinate } from '#lib/general/geodesy.ts';
import { COORDINATE_FACTOR, decodeCoordinates, encodeCoordinates } from '#lib/hikes/polyline.ts';

/** What a link says a drawing is: the stops' places and the three facts beside them. */
export interface DraftLink {
	readonly stops: readonly Coordinate[];
	readonly returnsToStart: boolean;
	readonly followsPaths: boolean;
	readonly startIsOpen: boolean;
}

/**
 * Why a fragment is no drawing:
 * - `unsupportedVersion`: a later site's, or not one of ours.
 * - `malformed`: not in the format, or saying what no drawing is.
 * - `tooManyStops`: more stops than a drawing holds.
 */
export type DraftLinkProblem = 'unsupportedVersion' | 'malformed' | 'tooManyStops';

export type DraftLinkRead =
	| { readonly ok: true; readonly link: DraftLink }
	| { readonly ok: false; readonly problem: DraftLinkProblem };

const VERSION = '1';
const LOOP = 'l';
const STRAIGHT = 's';
const OPEN_START = 'o';
/**
 * The most stops a link holds: far past a long day's drawing, and a bound on
 * what a stranger's asks. A drawing takes no more (`stop-placement.ts`), so
 * every drawing made here opens again from its link.
 */
export const MAXIMUM_STOPS = 500;
/**
 * The most digits a stop takes: seven chunks a number, which holds any
 * difference of a coordinate. A longer fragment is too many stops, refused
 * before it is decoded.
 */
const MAXIMUM_DIGITS_PER_STOP = 14;
/** The polyline's characters are 63 up; a chunk is one of 64 values. */
const POLYLINE_OFFSET = 63;
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const FLAGS = /^l?s?o?$/;
const LOOP_STOPS = 3;

const EMPTY_LINK: DraftLink = {
	stops: [],
	returnsToStart: false,
	followsPaths: true,
	startIsOpen: false
};

/** The fragment for `link`, without its "#": empty for a drawing with no stops. */
export function draftFragment(link: DraftLink): string {
	if (link.stops.length === 0) return '';
	const flags =
		(link.returnsToStart ? LOOP : '') +
		(link.followsPaths ? '' : STRAIGHT) +
		(link.startIsOpen ? OPEN_START : '');
	const polyline = encodeCoordinates(link.stops, COORDINATE_FACTOR);
	const stops = Array.from(
		polyline,
		(character) => DIGITS[character.charCodeAt(0) - POLYLINE_OFFSET]
	).join('');
	return `${VERSION}.${flags}.${stops}`;
}

/** The drawing in `fragment`, with or without its "#". An empty one is an empty drawing. */
export function readDraftFragment(fragment: string): DraftLinkRead {
	const text = decoded(fragment.startsWith('#') ? fragment.slice(1) : fragment);
	if (text === null) return { ok: false, problem: 'malformed' };
	if (text === '') return { ok: true, link: EMPTY_LINK };
	const [version, flags, stops, ...rest] = text.split('.');
	if (version !== VERSION) return { ok: false, problem: 'unsupportedVersion' };
	if (flags === undefined || stops === undefined || rest.length > 0) {
		return { ok: false, problem: 'malformed' };
	}
	return linkOf(flags, stops);
}

/** The drawing of the flags and the stops a fragment of this version holds. */
function linkOf(flags: string, digits: string): DraftLinkRead {
	if (!FLAGS.test(flags)) return { ok: false, problem: 'malformed' };
	const stops = stopsIn(digits);
	if (stops === 'tooManyStops' || stops === null)
		return { ok: false, problem: stops ?? 'malformed' };
	const link = {
		stops,
		returnsToStart: flags.includes(LOOP),
		followsPaths: !flags.includes(STRAIGHT),
		startIsOpen: flags.includes(OPEN_START)
	};
	return isConsistent(link) ? { ok: true, link } : { ok: false, problem: 'malformed' };
}

/** `text` with any percent-escapes something on the way put in undone, or `null` for broken ones. */
function decoded(text: string): string | null {
	try {
		return decodeURIComponent(text);
	} catch {
		return null;
	}
}

function stopsIn(digits: string): Coordinate[] | 'tooManyStops' | null {
	if (digits.length === 0) return null;
	if (digits.length > MAXIMUM_STOPS * MAXIMUM_DIGITS_PER_STOP) return 'tooManyStops';
	let polyline = '';
	for (const digit of digits) {
		const value = DIGITS.indexOf(digit);
		if (value < 0) return null;
		polyline += String.fromCharCode(value + POLYLINE_OFFSET);
	}
	// No limit it could reach: every stop takes two digits at least.
	const coordinates = decodeCoordinates(polyline, digits.length, COORDINATE_FACTOR);
	if (coordinates === null) return null;
	if (coordinates.length > MAXIMUM_STOPS) return 'tooManyStops';
	const onTheGlobe = coordinates.every(({ latitude, longitude }) =>
		isCoordinate(latitude, longitude)
	);
	return onTheGlobe ? coordinates : null;
}

/** Whether the flags say what a drawing of these stops can be. */
function isConsistent(link: DraftLink): boolean {
	if (link.returnsToStart && link.stops.length < LOOP_STOPS) return false;
	return !link.startIsOpen || link.stops.length === 1;
}
