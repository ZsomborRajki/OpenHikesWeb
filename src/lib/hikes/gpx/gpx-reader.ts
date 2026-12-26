//
// Reads a GPX file into lines, as the iOS app's importer does
// (GPXImport.swift): the file's track points, or failing those its route
// points, or failing those its waypoints, are the line; each `<trkseg>`
// after the first starts a new stretch, as a pause does; a file of several
// tracks is a line for each, never one line joined across the gaps.
//
// What a line keeps: its points' heights and their times as the seconds
// since its first timed point, and that point's time, which they count from;
// its name, the track's own or the file's;
// its description; and every other waypoint as a place, as many as a share
// document holds. A waypoint the app wrote as a photograph is not a place.
// In a file of several tracks a waypoint belongs to the track it lies on,
// within 50 m, the nearest of two; one on none of them is dropped
// (`track-split.ts`).
//
// A dropped file was chosen by its reader, but whoever wrote it is anyone,
// so the app's limits hold: 32 MiB, half a million points and 50 tracks.
//
// The editor hands in a DOM parser. Bulk import runs in a worker,
// where a streaming parser feeds the same document reader.
//

import { boundedText, boundedTitle } from '#lib/general/bounded-text.ts';
import { isKnownPlaceKind, placeKindName } from '../hike-figures.ts';
import type { RoutePoint } from '../route.ts';
import type { SharedPlace } from '../share-document.ts';
import {
	parsedDocument,
	type ContainerWords,
	type DocumentRead,
	type ParsedDocument,
	type ParsedPoint,
	type ParsedSegment,
	type XmlElement
} from './gpx-document.ts';
import { gpxPoint, withoutPlaceholders, type GpxClock, type GpxPoint } from './gpx-points.ts';
import { sharedOut } from './track-split.ts';

/** Builds the element tree of an XML text, or answers `null` for text that is not well-formed XML. */
export type XmlParser = (text: string) => XmlElement | null;

// Preserve the export name, while letting an unnamed waypoint take
// the language of the map without mistaking a real name for a label.
export interface GpxPlace extends SharedPlace {
	readonly unnamed?: true;
}

/** One line of a file. */
export interface GpxLine {
	readonly trackIndex?: number;
	readonly name: string | null;
	readonly notes: string | null;
	/** Two points or more. */
	readonly route: readonly RoutePoint[];
	readonly places: readonly GpxPlace[];
	/** The time its points' seconds count from, in milliseconds since 1970, or `null` for a line with no time. */
	readonly startsAt: number | null;
}

/**
 * Why a file is no line:
 * - `unreadable`: not XML a parser could read.
 * - `notGpx`: XML, but not a GPX document.
 * - `noTrack`: no point anywhere in it the map can draw.
 * - `tooShort`: one point, which is a place and not a line.
 * - `tooLarge`: past the app's limits.
 */
export type GpxProblem = 'unreadable' | 'notGpx' | 'noTrack' | 'tooShort' | 'tooLarge';

export type GpxRead =
	| {
			readonly ok: true;
			readonly lines: readonly GpxLine[];
			readonly skipped?: readonly { track: number; problem: 'tooShort' | 'noTrack' }[];
	  }
	| { readonly ok: false; readonly problem: GpxProblem };

/** What one file may cost (GPXImport+Limits.swift:52-65). */
export const MAXIMUM_GPX_BYTES = 32 * 1024 * 1024;
const MAXIMUM_POINTS = 500_000;

/** As many places as a share document holds. */
const MAXIMUM_PLACES = 500;
// GPXImport.swift on iOS 1.8 reads only the first 200 waypoints.
export const IOS_WAYPOINTS = 200;
/** A description's bound, and a place note's (TextBound.notes; HikeLinkDocument.swift:350). */
const NOTES_CHARACTERS = 4096;
const PLACE_NOTE_CHARACTERS = 1024;
/** What the app writes a photograph's waypoint as (GPXExport.swift:179-182). */
const PHOTOGRAPH_LABEL = 'photo';

export type StreamParser = (
	text: string,
	limit: number
) => DocumentRead | { ok: false; problem: 'notGpx' | 'unreadable' };
/** The lines in `text`, a GPX file, parsed by `parseXml`, its times read by `clock`. */
export function readGpx(
	text: string,
	parseXml: XmlParser | StreamParser,
	clock: GpxClock
): GpxRead {
	if (isTooLarge(text)) return { ok: false, problem: 'tooLarge' };
	const root = parseXml(text, MAXIMUM_POINTS);
	if (root === null) return { ok: false, problem: 'unreadable' };
	if ('ok' in root) return root.ok ? linesOf(root.document, clock) : root;
	if (root.localName !== 'gpx') return { ok: false, problem: 'notGpx' };
	const read = parsedDocument(root, MAXIMUM_POINTS);
	return read.ok ? linesOf(read.document, clock) : read;
}

/** Whether `text` takes more than 32 MiB of UTF-8, counted without encoding it. */
function isTooLarge(text: string): boolean {
	if (text.length > MAXIMUM_GPX_BYTES) return true;
	if (text.length * 3 <= MAXIMUM_GPX_BYTES) return false;
	let bytes = 0;
	for (let index = 0; index < text.length; index++) {
		const code = text.charCodeAt(index);
		// A surrogate pair is four bytes, two for each half.
		bytes += code < 0x80 ? 1 : code < 0x800 || (code >= 0xd800 && code <= 0xdfff) ? 2 : 3;
	}
	return bytes > MAXIMUM_GPX_BYTES;
}

interface Container {
	readonly container: number;
	readonly segments: readonly (readonly GpxPoint[])[];
}

/** The lines of a document, chosen as the app chooses them (GPXImport.swift:236-295). */
function linesOf(document: ParsedDocument, clock: GpxClock): GpxRead {
	const hasTrackPoints = document.trackSegments.some((segment) => segment.points.length > 0);
	const hasRoutePoints = document.routeSegments.some((segment) => segment.points.length > 0);
	const [source, words] = hasTrackPoints
		? [document.trackSegments, document.trackWords]
		: hasRoutePoints
			? [document.routeSegments, document.routeWords]
			: [[{ container: 0, points: document.waypoints }], document.trackWords];
	const containers = grouped(source, hasTrackPoints, clock);
	if (containers.length === 0) return { ok: false, problem: 'noTrack' };
	const lines = containers.filter((container) => pointCount(container) >= 2);
	if (lines.length === 0) return { ok: false, problem: 'tooShort' };

	// A file whose waypoints are its line has just read them as the line, not as places.
	const places =
		hasTrackPoints || hasRoutePoints
			? document.waypoints.flatMap((point) => placeOf(point, clock) ?? [])
			: [];
	const built = withPlaces(lines, words, document, places);
	if (!hasTrackPoints && !hasRoutePoints) return { ok: true, lines: built };
	return indexedTracks(words, containers, lines, built);
}

// The editor selects by position among surviving lines. Source attribution
// and bulk refusal labels instead count every original track.
function indexedTracks(
	words: ReadonlyMap<number, ContainerWords>,
	containers: Container[],
	lines: Container[],
	built: GpxLine[]
): GpxRead {
	const counts = new Map(containers.map((line) => [line.container, pointCount(line)]));
	const skipped: { track: number; problem: 'tooShort' | 'noTrack' }[] = [];
	for (const track of words.keys()) {
		const count = counts.get(track) ?? 0;
		if (count < 2) skipped.push({ track, problem: count ? 'tooShort' : 'noTrack' });
	}
	if (!skipped.length) return { ok: true, lines: built };
	return {
		ok: true,
		skipped,
		lines: built.map((line, i) => ({ ...line, trackIndex: lines[i]?.container ?? i }))
	};
}

/**
 * Each container as a line with its places: a lone one with the file's own
 * name, description and every place, several each with its own words and
 * the places that lie on it.
 */
function withPlaces(
	lines: readonly Container[],
	words: ReadonlyMap<number, ContainerWords>,
	document: ParsedDocument,
	places: readonly GpxPlace[]
): GpxLine[] {
	const [only] = lines;
	if (lines.length === 1 && only !== undefined) {
		const own = words.get(only.container) ?? {};
		const { name, description } = document.metadata;
		const file = description === undefined ? {} : { description };
		const line = lineOf(only, nonEmpty(own.name) ?? nonEmpty(name), [own, file]);
		return [{ ...line, places: places.slice(0, MAXIMUM_PLACES) }];
	}
	const built = lines.map((container) => {
		const own = words.get(container.container) ?? {};
		return lineOf(container, nonEmpty(own.name), [own]);
	});
	const shared = sharedOut(
		places,
		built.map(({ route }) => route),
		MAXIMUM_PLACES
	);
	return built.map((line, index) => ({ ...line, places: shared[index] ?? [] }));
}

/** The segments that kept a point, grouped by the container they came from, in order. */
function grouped(
	source: readonly ParsedSegment[],
	isRecordedTrack: boolean,
	clock: GpxClock
): Container[] {
	const containers: { container: number; segments: GpxPoint[][] }[] = [];
	for (const segment of source) {
		const judged = segment.points.flatMap((point) => gpxPoint(point, clock) ?? []);
		const points = withoutPlaceholders(judged, isRecordedTrack);
		if (points.length === 0) continue;
		const last = containers.at(-1);
		if (last?.container === segment.container) last.segments.push(points);
		else containers.push({ container: segment.container, segments: [points] });
	}
	return containers;
}

function pointCount({ segments }: Container): number {
	return segments.reduce((count, segment) => count + segment.length, 0);
}

/** A container as a line: one point after another, each segment after the first a new stretch. */
function lineOf(
	{ segments }: Container,
	name: string | null,
	descriptions: readonly ContainerWords[]
): Omit<GpxLine, 'places'> {
	const first = segments.flat().find((point) => point.time !== null)?.time ?? null;
	const route = segments.flatMap((segment, index) =>
		segment.map((point, at): RoutePoint => ({
			latitude: point.latitude,
			longitude: point.longitude,
			...(point.elevation === null ? {} : { elevation: point.elevation }),
			...(point.time === null || first === null ? {} : { seconds: (point.time - first) / 1000 }),
			...(index > 0 && at === 0 ? { startsSegment: true } : {})
		}))
	);
	const notes = descriptions
		.flatMap(({ description, comment }) => [description, comment])
		.map(nonEmpty)
		.find((text) => text !== null);
	return {
		name: boundedTitle(name),
		notes: boundedText(notes, NOTES_CHARACTERS),
		route,
		startsAt: first
	};
}

/** A waypoint as a place, or `null` for a photograph or one the map cannot draw (GPXImport.swift:456-465). */
function placeOf(waypoint: ParsedPoint, clock: GpxClock): GpxPlace | null {
	const labels = [waypoint.symbol, waypoint.name].map((label) => label?.toLowerCase());
	if (labels.includes(PHOTOGRAPH_LABEL)) return null;
	const point = gpxPoint(waypoint, clock);
	if (point === null) return null;
	const symbol = waypoint.symbol?.toLowerCase() ?? '';
	const kind = isKnownPlaceKind(symbol) ? symbol : 'place';
	const name = boundedTitle(waypoint.name);
	return {
		latitude: point.latitude,
		longitude: point.longitude,
		name: name ?? placeKindName(kind),
		...(name === null ? { unnamed: true } : {}),
		kind,
		note: boundedText(waypoint.note, PLACE_NOTE_CHARACTERS)
	};
}

/** `text` trimmed, or `null` for none or nothing but white space. */
function nonEmpty(text: string | null | undefined): string | null {
	const trimmed = text?.trim() ?? '';
	return trimmed === '' ? null : trimmed;
}
