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
// (GPXTrackSplit.swift).
//
// A dropped file was chosen by its reader, but whoever wrote it is anyone,
// so the app's limits hold: 32 MiB, half a million points and 50 tracks.
//
// Reading the XML needs the browser (`XmlParser`, handed in). Everything
// after it is here, and judges the elements it is handed.
//

import { boundedText, boundedTitle } from '#lib/general/bounded-text.ts';
import {
	boundsOf,
	continuousLongitudes,
	distanceMeters,
	longitudeNear,
	type Coordinate
} from '#lib/general/geodesy.ts';
import { projectOntoSegment } from '#lib/routing/trail-graph-index.ts';
import { isKnownPlaceKind, placeKindName } from '../hike-figures.ts';
import type { RoutePoint } from '../route.ts';
import type { SharedPlace } from '../share-document.ts';
import {
	parsedDocument,
	type ContainerWords,
	type ParsedDocument,
	type ParsedPoint,
	type ParsedSegment,
	type XmlElement
} from './gpx-document.ts';
import { gpxPoint, withoutPlaceholders, type GpxPoint } from './gpx-points.ts';

/** Builds the element tree of an XML text, or answers `null` for text that is not well-formed XML. */
export type XmlParser = (text: string) => XmlElement | null;

/** One line of a file. */
export interface GpxLine {
	readonly name: string | null;
	readonly notes: string | null;
	/** Two points or more. */
	readonly route: readonly RoutePoint[];
	readonly places: readonly SharedPlace[];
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
	| { readonly ok: true; readonly lines: readonly GpxLine[] }
	| { readonly ok: false; readonly problem: GpxProblem };

/** What one file may cost (GPXImport+Limits.swift:52-65). */
export const MAXIMUM_GPX_BYTES = 32 * 1024 * 1024;
const MAXIMUM_POINTS = 500_000;
const MAXIMUM_TRACKS = 50;
/** As many places as a share document holds. */
const MAXIMUM_PLACES = 500;
/** A description's bound, and a place note's (TextBound.notes; HikeLinkDocument.swift:350). */
const NOTES_CHARACTERS = 4096;
const PLACE_NOTE_CHARACTERS = 1024;
/** How far from a track a waypoint may lie and be on it (TrailPlace.swift:381). */
const TOUCHED_OFF_ROUTE_METERS = 50;
/** What the app writes a photograph's waypoint as (GPXExport.swift:179-182). */
const PHOTOGRAPH_LABEL = 'photo';
const METERS_PER_DEGREE = 111_320;
/** A floor on a degree of longitude's share of a degree of latitude, near a pole. */
const MINIMUM_LONGITUDE_SCALE = 0.01;

/**
 * The lines in `text`, a GPX file, parsed by `parseXml`. `now` is the time
 * a point's time may be no more than a day past, in milliseconds since 1970.
 */
export function readGpx(text: string, parseXml: XmlParser, now: number): GpxRead {
	if (isTooLarge(text)) return { ok: false, problem: 'tooLarge' };
	const root = parseXml(text);
	if (root === null) return { ok: false, problem: 'unreadable' };
	if (root.localName !== 'gpx') return { ok: false, problem: 'notGpx' };
	const read = parsedDocument(root, MAXIMUM_POINTS);
	return read.ok ? linesOf(read.document, now) : read;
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
function linesOf(document: ParsedDocument, now: number): GpxRead {
	const hasTrackPoints = document.trackSegments.some((segment) => segment.points.length > 0);
	const hasRoutePoints = document.routeSegments.some((segment) => segment.points.length > 0);
	const [source, words] = hasTrackPoints
		? [document.trackSegments, document.trackWords]
		: hasRoutePoints
			? [document.routeSegments, document.routeWords]
			: [[{ container: 0, points: document.waypoints }], document.trackWords];
	const containers = grouped(source, hasTrackPoints, now);
	if (containers.length === 0) return { ok: false, problem: 'noTrack' };
	const lines = containers.filter((container) => pointCount(container) >= 2);
	if (lines.length === 0) return { ok: false, problem: 'tooShort' };
	if (lines.length > MAXIMUM_TRACKS) return { ok: false, problem: 'tooLarge' };
	// A file whose waypoints are its line has just read them as the line, not as places.
	const places =
		hasTrackPoints || hasRoutePoints
			? document.waypoints.flatMap((point) => placeOf(point, now) ?? [])
			: [];
	return { ok: true, lines: withPlaces(lines, words, document, places) };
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
	places: readonly SharedPlace[]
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
		built.map(({ route }) => route)
	);
	return built.map((line, index) => ({ ...line, places: shared[index] ?? [] }));
}

/** The segments that kept a point, grouped by the container they came from, in order. */
function grouped(
	source: readonly ParsedSegment[],
	isRecordedTrack: boolean,
	now: number
): Container[] {
	const containers: { container: number; segments: GpxPoint[][] }[] = [];
	for (const segment of source) {
		const judged = segment.points.flatMap((point) => gpxPoint(point, now) ?? []);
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
function placeOf(waypoint: ParsedPoint, now: number): SharedPlace | null {
	const labels = [waypoint.symbol, waypoint.name].map((label) => label?.toLowerCase());
	if (labels.includes(PHOTOGRAPH_LABEL)) return null;
	const point = gpxPoint(waypoint, now);
	if (point === null) return null;
	const symbol = waypoint.symbol?.toLowerCase() ?? '';
	const kind = isKnownPlaceKind(symbol) ? symbol : 'place';
	return {
		latitude: point.latitude,
		longitude: point.longitude,
		name: boundedTitle(waypoint.name) ?? placeKindName(kind),
		kind,
		note: boundedText(waypoint.note, PLACE_NOTE_CHARACTERS)
	};
}

/**
 * `places` shared out among `routes`: each to the nearest it lies within
 * 50 m of, the first on a tie, or to none; at most a share document's
 * worth each (GPXTrackSplit.swift:80-91).
 */
function sharedOut(
	places: readonly SharedPlace[],
	routes: readonly (readonly RoutePoint[])[]
): SharedPlace[][] {
	const reaches = routes.map(reachOf);
	const shared = routes.map((): SharedPlace[] => []);
	for (const place of places) {
		let nearest: { readonly index: number; readonly meters: number } | null = null;
		for (const [index, route] of routes.entries()) {
			if (reaches[index]?.(place) !== true) continue;
			const meters = offRouteMeters(place, route);
			if (meters <= TOUCHED_OFF_ROUTE_METERS && meters < (nearest?.meters ?? Infinity)) {
				nearest = { index, meters };
			}
		}
		const kept = nearest === null ? undefined : shared[nearest.index];
		if (kept !== undefined && kept.length < MAXIMUM_PLACES) kept.push(place);
	}
	return shared;
}

/**
 * Whether a place could lie on `route`: inside its box grown by 50 m, its
 * longitudes taken the short way round so a track across the antimeridian
 * is a narrow box and not the world.
 */
function reachOf(route: readonly RoutePoint[]): (place: Coordinate) => boolean {
	const { south, west, north, east } = boundsOf(continuousLongitudes(route)) ?? {
		south: 0,
		west: 0,
		north: 0,
		east: 0
	};
	const latitudeMargin = TOUCHED_OFF_ROUTE_METERS / METERS_PER_DEGREE;
	const steepest = Math.max(Math.abs(south), Math.abs(north));
	const longitudeMargin =
		TOUCHED_OFF_ROUTE_METERS /
		(METERS_PER_DEGREE * Math.max(Math.cos((steepest * Math.PI) / 180), MINIMUM_LONGITUDE_SCALE));
	return ({ latitude, longitude }) => {
		const near = longitudeNear(longitude, (west + east) / 2);
		return (
			latitude >= south - latitudeMargin &&
			latitude <= north + latitudeMargin &&
			near >= west - longitudeMargin &&
			near <= east + longitudeMargin
		);
	};
}

/**
 * How far `place` is from the ground `route` walked: its walked legs, and
 * a point with a pause on both sides of it; never a paused leg
 * (GPXTrackSplit.swift:371-411).
 */
function offRouteMeters(place: Coordinate, route: readonly RoutePoint[]): number {
	let nearest = Infinity;
	for (const [index, point] of route.entries()) {
		const next = route[index + 1];
		const leavesPaused = next === undefined || next.startsSegment === true;
		if (!leavesPaused)
			nearest = Math.min(nearest, projectOntoSegment(place, point, next).offRouteMeters);
		// A pause on both sides of it, or the one side it has: a lone fix the file recorded.
		const arrivesPaused = index === 0 || point.startsSegment === true;
		if (arrivesPaused && leavesPaused) nearest = Math.min(nearest, distanceMeters(place, point));
	}
	return nearest;
}

/** `text` trimmed, or `null` for none or nothing but white space. */
function nonEmpty(text: string | null | undefined): string | null {
	const trimmed = text?.trim() ?? '';
	return trimmed === '' ? null : trimmed;
}
