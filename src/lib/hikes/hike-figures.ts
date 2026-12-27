import { fill, type Catalog } from '#lib/general/catalog.ts';
//
// A shared hike's figures, in the words the screens show them in.
//
// The figures are the iOS app's own, as the document carried them. One the
// app could not know is left out. A missing distance and the additional
// timing figures are measured here.
//

import type { HikeTiming } from './hike-timing.ts';
import {
	formatDateTime,
	formatDay,
	type Measurements,
	formatDuration
} from '#lib/general/formatting.ts';
import { routeLengthMeters } from './route-statistics.ts';
import type { SharedHike } from './share-document.ts';

/** One figure with its caption: "Ascent", "640 m". */
export interface StatisticTile {
	readonly caption: string;
	readonly value: string;
}

/** The figures a hike has, in reading order: a shared hike's, or an edited line's. */
export function figureTiles(
	hike: Pick<SharedHike, 'figures' | 'route'>,
	format: Measurements,
	t: Catalog,
	timing?: HikeTiming
): StatisticTile[] {
	const { figures } = hike;
	const distance = figures.distanceMeters ?? timing?.distance ?? routeLengthMeters(hike.route);
	const tile = (caption: string, value: number | null, format: (value: number) => string) =>
		value === null ? [] : [{ caption, value: format(value) }];
	const rate = (value: number) => format.speed(value);
	const moment = (caption: string, date: Date | null) =>
		date ? [{ caption, value: formatDateTime(date, format.locale) }] : [];
	const meters = (value: number) => format.elevation(value);
	const time = (value: number) => formatDuration(value, format.locale);
	return [
		{ caption: t.distance, value: format.roadDistance(distance) },
		...tile(t.ascent, figures.ascentMeters, meters),
		...tile(t.descent, figures.descentMeters, meters),
		...tile(t.highestPoint, figures.highestMeters, meters),
		...tile(t.lowestPoint, figures.lowestMeters, meters),
		...tile(t.duration, figures.durationSeconds, time),
		...tile(t.movingTime, figures.movingSeconds, time),
		...(timing
			? [
					...tile(t.overallSpeed, timing.overall, rate),
					...tile(t.movingSpeed, timing.moving, rate),
					...tile(timing.start ? t.maxSpeed : t.estimatedSpeed, timing.maximum, rate),
					...moment(t.start, timing.start),
					...moment(t.end, timing.end)
				]
			: []),
		...tile(t.walkingTime, figures.estimatedSeconds, (value) =>
			fill(t.aboutDuration, { time: time(value) })
		)
	];
}

/** What the hike is, and its day: "A walk recorded with OpenHikes · June 12, 2026". */
export function hikeSubtitle(hike: SharedHike, locale: string, t: Catalog): string {
	return `${hikeKindDescription(hike, t)} · ${formatDay(hike.date, locale)}`;
}

function hikeKindDescription(hike: SharedHike, t: Catalog): string {
	if (hike.kind === 'trail') return t.aTrail;
	return hike.recorded ? t.recordedWalk : t.aWalk;
}

const PLACE_KIND_NAMES = {
	camp: 'Camp',
	caution: 'Caution',
	junction: 'Junction',
	parking: 'Parking',
	shelter: 'Shelter',
	summit: 'Summit',
	viewpoint: 'Viewpoint',
	water: 'Water'
} as const satisfies Readonly<Record<string, string>>;

/**
 * Whether `kind` is one of the app's own symbols. A document's kind is free
 * text, so it is looked up as a key of the table and nothing else: a kind of
 * "constructor" is not an `Object`'s.
 */
export function isKnownPlaceKind(kind: string): kind is keyof typeof PLACE_KIND_NAMES {
	return Object.hasOwn(PLACE_KIND_NAMES, kind);
}

/** What a place is, in a word: "Shelter". A kind this page does not know is a "Place". */
export function placeKindName(kind: string, t?: Catalog): string {
	if (t) return isKnownPlaceKind(kind) ? t[kind] : t.place;
	return isKnownPlaceKind(kind) ? PLACE_KIND_NAMES[kind] : 'Place';
}
