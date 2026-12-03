//
// An edit of a shared hike in a link: the fragment of the editor's address,
// /<id>/edit#…, which is all the site keeps of an edit. A reload keeps it
// because the address does, and an edit is sent to someone by sending its
// address. The fragment never reaches the server.
//
// It holds the edit, not the line: the cuts and the steps, made on the shared
// document's line, which never changes (a changed hike gets a new link). So
// reading it back and making its steps again on that line is the edit that
// was made, exactly: a step keeps whole millimeters (`edit-session.ts`), and
// a path drawn along a trail is kept whole, as the millionths of a degree it
// was rounded to. A path is kept rather than asked of the router again,
// whose archive of trails may have changed since.
//
// THE FORMAT
//
//   <version> "." <line> "." <cuts> ( "." <step> )*
//
//   version  "1"
//   line     how many points the line has: an edit of another line is refused
//   cuts     the start cut, the end cut, and the ends whose pause they take off
//            (bit 1 the start, bit 2 the end)
//   step     a letter, the step's numbers, and for a step that draws ground,
//            "~" and its path:
//              "c" "~" path         the line closed along the path
//              "o"                  out and back
//              "p" from to          the stretch taken out
//              "r" from to "~" path the stretch drawn along the path
//              "v"                  turned round
//              "s" meters           the loop begun this far along
//              "t" from to pauses   cut
//
// Numbers are whole: distances in millimeters, with -1 for the end of the
// line, whatever its length. Each list of them is one stream of
// `hikes/polyline.ts`, each number written as its difference from the one
// before; a path is the polyline of its coordinates at six decimals. Both
// are written in base64url digits (`toLinkDigits`), so every character of a
// link is one no address bar, messenger or mail client escapes or cuts a link
// at. A straight path is no digits at all: "r…~".
//
// An unedited line is no fragment at all. A cut and a stretch straightened take
// about 30 characters; a stretch drawn along a trail about 5 more for each of
// its points. At most 100 steps, as the editor makes, and 6,000 points of
// path among them, as the app keeps (RouteStep.swift:162).
//
// A fragment is text a stranger may have written, so reading one never
// throws: what cannot be read is no edit, and a reason.
//

import { isCoordinate } from '#lib/general/geodesy.ts';
import {
	COORDINATE_FACTOR,
	decodeCoordinates,
	decodeIntegers,
	encodeCoordinates,
	encodeIntegers,
	fromLinkDigits,
	toLinkDigits
} from '#lib/hikes/polyline.ts';
import { MAXIMUM_STEPS, type Cuts } from './edit-session.ts';
import {
	MAXIMUM_PATH_COORDINATES,
	pathCoordinateCount,
	type RoutePath,
	type RouteStep
} from './route-steps.ts';
import type { Stretch } from './route-trim.ts';

/** What a link says an edit is. */
export interface EditLink {
	/** How many points the line it was made on has. */
	readonly pointCount: number;
	readonly steps: readonly RouteStep[];
	readonly cuts: Cuts;
}

/**
 * Why a fragment is no edit:
 * - `unsupportedVersion`: a later site's, or not one of ours.
 * - `malformed`: not in the format, or saying what no edit is.
 * - `otherLine`: an edit of a line with another number of points.
 * - `tooLarge`: more steps, or more path, than an edit keeps.
 */
export type EditLinkProblem = 'unsupportedVersion' | 'malformed' | 'otherLine' | 'tooLarge';

export type EditLinkRead =
	| { readonly ok: true; readonly steps: readonly RouteStep[]; readonly cuts: Cuts | null }
	| { readonly ok: false; readonly problem: EditLinkProblem };

const VERSION = '1';
const FIELDS = '.';
const PATH = '~';
/** The longest fragment read: the most path, at fourteen digits a point, and the steps around it. */
const MAXIMUM_FRAGMENT_LENGTH = MAXIMUM_PATH_COORDINATES * 14 + MAXIMUM_STEPS * 32;
/**
 * The largest difference a stream's seven chunks hold. A line long enough
 * for its distances to differ by more, some 17,000 km, keeps no edit.
 */
const MAXIMUM_DIFFERENCE = 2 ** 34 - 1;
const MILLIMETERS_PER_METER = 1000;
/** How a distance to the end of the line is written. */
const TO_THE_END = -1;
const BOTH_END_PAUSES = 3;

const LETTERS = {
	closeLoop: 'c',
	outAndBack: 'o',
	pause: 'p',
	replace: 'r',
	reverse: 'v',
	startAt: 's',
	trim: 't'
} as const satisfies Record<RouteStep['kind'], string>;

/**
 * The fragment for `link`, without its "#": empty for an edit that changes
 * nothing, and `null` for one too long for a link to hold.
 */
export function editFragment(link: EditLink): string | null {
	const cut =
		link.cuts.stretch.from > 0 || link.cuts.stretch.to !== Infinity || link.cuts.pauses !== 0;
	if (link.steps.length === 0 && !cut) return '';
	const fields = [
		VERSION,
		numbers([link.pointCount]),
		numbers([...distances(link.cuts.stretch), link.cuts.pauses]),
		...link.steps.map(stepText)
	];
	if (fields.some((field) => field === null)) return null;
	const text = fields.join(FIELDS);
	return text.length > MAXIMUM_FRAGMENT_LENGTH ? null : text;
}

/**
 * The edit in `fragment`, with or without its "#", of a line of `pointCount`
 * points. An empty fragment is no edit: no steps, and no cuts.
 */
export function readEditFragment(fragment: string, pointCount: number): EditLinkRead {
	const text = decoded(fragment.startsWith('#') ? fragment.slice(1) : fragment);
	if (text === null) return { ok: false, problem: 'malformed' };
	if (text === '') return { ok: true, steps: [], cuts: null };
	if (text.length > MAXIMUM_FRAGMENT_LENGTH) return { ok: false, problem: 'tooLarge' };
	const [version, line, cuts, ...steps] = text.split(FIELDS);
	if (version !== VERSION) return { ok: false, problem: 'unsupportedVersion' };
	const count = numbersIn(line ?? '', 1);
	if (count === null) return { ok: false, problem: 'malformed' };
	if (count[0] !== pointCount) return { ok: false, problem: 'otherLine' };
	if (steps.length > MAXIMUM_STEPS) return { ok: false, problem: 'tooLarge' };
	return editOf(cuts ?? '', steps);
}

/** The edit the cuts and the steps of a fragment of this version hold. */
function editOf(cutsText: string, stepTexts: readonly string[]): EditLinkRead {
	const cuts = cutsOf(cutsText);
	if (cuts === null) return { ok: false, problem: 'malformed' };
	const steps: RouteStep[] = [];
	for (const text of stepTexts) {
		const step = stepOf(text);
		if (step === null) return { ok: false, problem: 'malformed' };
		steps.push(step);
	}
	if (pathCoordinateCount(steps) > MAXIMUM_PATH_COORDINATES) {
		return { ok: false, problem: 'tooLarge' };
	}
	return { ok: true, steps, cuts };
}

// MARK: Writing

function stepText(step: RouteStep): string | null {
	const letter = LETTERS[step.kind];
	switch (step.kind) {
		case 'closeLoop':
			return `${letter}${PATH}${pathText(step.path)}`;
		case 'outAndBack':
		case 'reverse':
			return letter;
		case 'pause':
			return joined(letter, numbers(distances(step.stretch)));
		case 'replace':
			return joined(letter, numbers(distances(step.stretch)), `${PATH}${pathText(step.path)}`);
		case 'startAt':
			return joined(letter, numbers([millimeters(step.meters)]));
		case 'trim':
			return joined(letter, numbers([...distances(step.stretch), step.endPauses]));
	}
}

function joined(...parts: readonly (string | null)[]): string | null {
	return parts.some((part) => part === null) ? null : parts.join('');
}

function distances({ from, to }: Stretch): number[] {
	return [millimeters(from), to === Infinity ? TO_THE_END : millimeters(to)];
}

function millimeters(meters: number): number {
	return Math.round(meters * MILLIMETERS_PER_METER);
}

/** `values` as one stream in link digits, or `null` for values too far apart for one. */
function numbers(values: readonly number[]): string | null {
	const fits = values.every(
		(value, index) => Math.abs(value - (values[index - 1] ?? 0)) <= MAXIMUM_DIFFERENCE
	);
	return fits ? toLinkDigits(encodeIntegers(values)) : null;
}

function pathText(path: RoutePath): string {
	return toLinkDigits(encodeCoordinates(path, COORDINATE_FACTOR));
}

// MARK: Reading

/** The step `text` writes, or `null` for text that is none. */
function stepOf(text: string): RouteStep | null {
	const [head = '', path, ...rest] = text.split(PATH);
	if (rest.length > 0) return null;
	const [letter, values] = [head.charAt(0), head.slice(1)];
	if (path === undefined) return plainStep(letter, values);
	const drawn = pathOf(path);
	if (drawn === null) return null;
	if (letter === LETTERS.closeLoop)
		return values === '' ? { kind: 'closeLoop', path: drawn } : null;
	return letter === LETTERS.replace ? stretchStep(values, { kind: 'replace', path: drawn }) : null;
}

/** A step that draws no ground: the whole line turned or doubled, a stretch taken out, a loop begun, a cut. */
function plainStep(letter: string, values: string): RouteStep | null {
	switch (letter) {
		case LETTERS.outAndBack:
			return values === '' ? { kind: 'outAndBack' } : null;
		case LETTERS.reverse:
			return values === '' ? { kind: 'reverse' } : null;
		case LETTERS.pause:
			return stretchStep(values, { kind: 'pause' });
		case LETTERS.startAt:
			return startAtStep(values);
		case LETTERS.trim: {
			const cut = cutsOf(values);
			return cut === null ? null : { kind: 'trim', stretch: cut.stretch, endPauses: cut.pauses };
		}
		default:
			return null;
	}
}

function startAtStep(values: string): RouteStep | null {
	const read = numbersIn(values, 1);
	const meters = read === null ? null : metersOf(read[0]);
	return meters !== null && meters > 0 ? { kind: 'startAt', meters } : null;
}

/** Two cuts and the pauses they take off, from the three numbers `values` write. */
function cutsOf(values: string): Cuts | null {
	const read = numbersIn(values, 3);
	const stretch = read === null ? null : stretchOf(read[0], read[1]);
	const pauses = read?.[2];
	return stretch === null || pauses === undefined || !isEndPauses(pauses)
		? null
		: { stretch, pauses };
}

/** A step of `kind` over the stretch `values` write. */
function stretchStep(
	values: string,
	kind: { readonly kind: 'pause' } | { readonly kind: 'replace'; readonly path: RoutePath }
): RouteStep | null {
	const read = numbersIn(values, 2);
	const stretch = read === null ? null : stretchOf(read[0], read[1]);
	return stretch === null ? null : { ...kind, stretch };
}

/** A stretch from two numbers of a link: a distance, then a distance or the end. */
function stretchOf(from: number | undefined, to: number | undefined): Stretch | null {
	const start = metersOf(from);
	if (start === null || to === undefined) return null;
	if (to === TO_THE_END) return { from: start, to: Infinity };
	const end = metersOf(to);
	return end !== null && end >= start ? { from: start, to: end } : null;
}

function metersOf(value: number | undefined): number | null {
	return value === undefined || value < 0 ? null : value / MILLIMETERS_PER_METER;
}

/** Exactly `count` whole numbers from `digits`, or `null`. */
function numbersIn(digits: string, count: number): number[] | null {
	const polyline = fromLinkDigits(digits);
	const values = polyline === null ? null : decodeIntegers(polyline, count);
	return values?.length === count ? values : null;
}

/** The path `digits` write, or `null` for digits that are no path on the globe. */
function pathOf(digits: string): RoutePath | null {
	const polyline = fromLinkDigits(digits);
	if (polyline === null) return null;
	const coordinates = decodeCoordinates(polyline, MAXIMUM_PATH_COORDINATES, COORDINATE_FACTOR);
	const onTheGlobe = coordinates?.every(({ latitude, longitude }) =>
		isCoordinate(latitude, longitude)
	);
	return onTheGlobe === true ? coordinates : null;
}

function isEndPauses(value: number): boolean {
	return Number.isInteger(value) && value >= 0 && value <= BOTH_END_PAUSES;
}

/** `text` with any percent-escapes something on the way put in undone, or `null` for broken ones. */
function decoded(text: string): string | null {
	try {
		return decodeURIComponent(text);
	} catch {
		return null;
	}
}
