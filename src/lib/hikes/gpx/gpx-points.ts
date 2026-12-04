//
// A GPX file's points judged as the iOS app's importer judges them
// (GPXImport.swift:507-529, GPXImport+Placeholders.swift, GPXImport+Time.swift):
// a coordinate the map cannot draw is dropped, a height no ground has is
// emptied, and so is a time no hike was walked at. Then the placeholders a
// logger writes for "no fix" and "no height" go: a point at exactly 0°, 0°;
// in a recorded track, a point a hundred kilometers from both its neighbours
// while they are close together; and a lone height a hundred meters off both
// its neighbours, reached more steeply than one in one.
//

import { distanceMeters, pathLengthMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { isRepresentable } from '#lib/routing/trail-graph-grid.ts';
import type { ParsedPoint } from './gpx-document.ts';

/** The device's clock, which a file is read by. */
export interface GpxClock {
	/** Now, in milliseconds since 1970: a point's time may be no more than a day past it. */
	readonly now: number;
	/**
	 * How many minutes the device's own time is ahead of UTC at `instant`,
	 * in milliseconds since 1970: what a time with no zone is read in.
	 */
	offsetMinutesAt(instant: number): number;
}

/** A point of a line, judged. */
export interface GpxPoint extends Coordinate {
	readonly elevation: number | null;
	/** Milliseconds since 1970, when the point has a time a hike can have. */
	readonly time: number | null;
}

/** Heights a place on the ground can have (PlausibleElevation.swift:32). */
const LOWEST_METERS = -500;
const HIGHEST_METERS = 9000;
/** How far a lone height must be from both neighbours to be a placeholder (PlausibleElevation.swift:36). */
const SPIKE_METERS = 100;
/** How far a point must be from both neighbours to be a teleport, and how close they must be (GPXImport+Placeholders.swift:16-19). */
const TELEPORT_METERS = 100_000;
const TELEPORT_NEIGHBOR_SPAN_METERS = 5000;
/** The first time accepted, 1990-01-01, and how far past now a time may be: a day (PlausibleTimestamp.swift:25-33). */
const EARLIEST_MILLISECONDS = Date.UTC(1990, 0, 1);
const FUTURE_TOLERANCE_MILLISECONDS = 24 * 60 * 60 * 1000;
const MILLISECONDS_PER_MINUTE = 60_000;

const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;

/**
 * `parsed` as a point of a line, or `null` for one the map cannot draw: a
 * point within 5° of a pole is bad data, not something to move onto the
 * map's edge (GPXImport.swift:507-529).
 */
export function gpxPoint(parsed: ParsedPoint, clock: GpxClock): GpxPoint | null {
	const { latitude, longitude, elevation } = parsed;
	if (latitude === null || longitude === null || !isRepresentable({ latitude, longitude })) {
		return null;
	}
	const isHeight = elevation !== null && elevation >= LOWEST_METERS && elevation <= HIGHEST_METERS;
	return {
		latitude,
		longitude,
		elevation: isHeight ? elevation : null,
		time: parsed.time === null ? null : timeIn(parsed.time, clock)
	};
}

/**
 * A GPX `<time>` in milliseconds since 1970, or `null` for one that is not
 * ISO 8601 or no time a hike was walked at. A time with no zone is read as
 * the device's own, as the app reads it (GPXImport+Time.swift:22-28): an
 * exporter that leaves the zone out is writing the time on the hiker's
 * clock, and an edit of the file leaves with every time in UTC.
 */
function timeIn(text: string, clock: GpxClock): number | null {
	const parts = ISO_TIME.exec(text);
	const wall = parts === null ? null : calendarTime(parts.slice(1, 7).map(Number));
	if (parts === null || wall === null) return null;
	const fraction = parts[7] === undefined ? 0 : Number(parts[7]) * 1000;
	const zone = parts[8];
	const time =
		zone === undefined
			? localInstant(wall, clock) + fraction
			: wall + fraction - offsetMinutes(zone) * MILLISECONDS_PER_MINUTE;
	const latest = clock.now + FUTURE_TOLERANCE_MILLISECONDS;
	return time >= EARLIEST_MILLISECONDS && time <= latest ? time : null;
}

/**
 * The moment the device's clock shows `wall`, given as if it were UTC. The
 * offset at `wall` itself is at most an hour off the one at that moment,
 * across a change of the clocks, so it is asked again where it led.
 */
function localInstant(wall: number, clock: GpxClock): number {
	const guess = wall - clock.offsetMinutesAt(wall) * MILLISECONDS_PER_MINUTE;
	return wall - clock.offsetMinutesAt(guess) * MILLISECONDS_PER_MINUTE;
}

/**
 * The year, month, day, hour, minute and second given, in milliseconds since
 * 1970, or `null` for a moment no calendar has: February 30 is not March 2.
 */
function calendarTime([
	year = 0,
	month = 0,
	day = 0,
	hour = 0,
	minute = 0,
	second = 0
]: readonly number[]): number | null {
	const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
	const read = [
		date.getUTCMonth() + 1,
		date.getUTCDate(),
		date.getUTCHours(),
		date.getUTCMinutes(),
		date.getUTCSeconds()
	];
	return read.every((value, index) => value === [month, day, hour, minute, second][index])
		? date.getTime()
		: null;
}

/** How far ahead of UTC a zone designator says its time is, in minutes. */
function offsetMinutes(zone: string): number {
	if (zone === 'Z') return 0;
	const digits = zone.replace(':', '');
	const minutes = Number(digits.slice(1, 3)) * 60 + Number(digits.slice(3, 5));
	return zone.startsWith('-') ? -minutes : minutes;
}

/**
 * `points` without the placeholder fixes and with the placeholder heights
 * emptied (GPXImport+Placeholders.swift:42-77). The teleport rule is for a
 * recorded track only: a planned route can space its stops widely for a
 * real out-and-back.
 */
export function withoutPlaceholders(
	points: readonly GpxPoint[],
	isRecordedTrack: boolean
): GpxPoint[] {
	const located = points.filter((point) => point.latitude !== 0 || point.longitude !== 0);
	const fixes = isRecordedTrack && located.length > 2 ? withoutTeleports(located) : located;
	return withoutSpikes(fixes);
}

/** `located` without a point far from both its neighbours while they are close, judged as written. */
function withoutTeleports(located: readonly GpxPoint[]): GpxPoint[] {
	return located.filter((here, index) => {
		const [before, after] = [located[index - 1], located[index + 1]];
		// The two ends have one neighbour each, and are left alone.
		if (before === undefined || after === undefined) return true;
		const isolated =
			distanceMeters(before, here) > TELEPORT_METERS &&
			distanceMeters(here, after) > TELEPORT_METERS &&
			distanceMeters(before, after) < TELEPORT_NEIGHBOR_SPAN_METERS;
		return !isolated;
	});
}

/**
 * `points` with the height of each spike emptied: a median of three over the
 * points with a height, a spike more than 100 m from both neighbours, those
 * two within 100 m of each other, and reached from either more steeply than
 * one in one along every point between (PlausibleElevation.swift:63-84).
 */
function withoutSpikes(points: readonly GpxPoint[]): GpxPoint[] {
	const measured = points.flatMap((point, index) => (point.elevation === null ? [] : [index]));
	const spikes = new Set<number>();
	for (let window = 0; window + 2 < measured.length; window++) {
		const [before, here, after] = measured.slice(window, window + 3) as [number, number, number];
		const [previous, height, next] = [before, here, after].map(
			(index) => points[index]?.elevation ?? 0
		) as [number, number, number];
		const rise = Math.abs(height - previous);
		const fall = Math.abs(height - next);
		if (!(rise > SPIKE_METERS && fall > SPIKE_METERS && Math.abs(next - previous) <= SPIKE_METERS))
			continue;
		const toBefore = pathLengthMeters(points.slice(before, here + 1));
		const toAfter = pathLengthMeters(points.slice(here, after + 1));
		if (rise > toBefore && fall > toAfter) spikes.add(here);
	}
	if (spikes.size === 0) return [...points];
	return points.map((point, index) => (spikes.has(index) ? { ...point, elevation: null } : point));
}
