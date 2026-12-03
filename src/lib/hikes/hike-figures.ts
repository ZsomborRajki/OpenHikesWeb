//
// A shared hike's figures, in the words the screens show them in.
//
// The figures are the iOS app's own, as the document carried them. One the
// app could not know is left out, never shown as zero; only a missing
// distance is measured here, from the line itself.
//

import {
	formatDay,
	formatDistance,
	formatDuration,
	formatElevation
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
	locale?: string
): StatisticTile[] {
	const { figures } = hike;
	const distance = figures.distanceMeters ?? routeLengthMeters(hike.route);
	const tile = (caption: string, value: number | null, format: (value: number) => string) =>
		value === null ? [] : [{ caption, value: format(value) }];
	const meters = (value: number) => formatElevation(value, locale);
	const time = (value: number) => formatDuration(value, locale);
	return [
		{ caption: 'Distance', value: formatDistance(distance, locale) },
		...tile('Ascent', figures.ascentMeters, meters),
		...tile('Descent', figures.descentMeters, meters),
		...tile('Highest Point', figures.highestMeters, meters),
		...tile('Lowest Point', figures.lowestMeters, meters),
		...tile('Duration', figures.durationSeconds, time),
		...tile('Moving Time', figures.movingSeconds, time),
		...tile('Walking Time', figures.estimatedSeconds, (value) => `About ${time(value)}`)
	];
}

/** What the hike is, and its day: "A walk recorded with OpenHikes · June 12, 2026". */
export function hikeSubtitle(hike: SharedHike, locale?: string): string {
	return `${hikeKindDescription(hike)} · ${formatDay(hike.date, locale)}`;
}

function hikeKindDescription(hike: SharedHike): string {
	if (hike.kind === 'trail') return 'A trail';
	return hike.recorded ? 'A walk recorded with OpenHikes' : 'A walk';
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
export function placeKindName(kind: string): string {
	return isKnownPlaceKind(kind) ? PLACE_KIND_NAMES[kind] : 'Place';
}
