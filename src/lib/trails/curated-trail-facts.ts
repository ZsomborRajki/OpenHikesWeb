// CuratedTrailFacts.swift. Waymarks carry the color of the route, the
// first component of osmc:symbol. The drawing on the blaze can differ.

import { boundedText, trimmedAsTheAppTrims } from '#lib/general/bounded-text.ts';
import { CLOSING_TOLERANCE_METERS, distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';

// TextBound.credit in BoundedText.swift.
const CREDIT_CHARACTERS = 64;
export const COLORS = [
	'black',
	'blue',
	'brown',
	'grey',
	'green',
	'orange',
	'purple',
	'red',
	'white',
	'yellow'
] as const;

function color(raw: string | undefined) {
	const name = trimmedAsTheAppTrims(raw ?? '').toLowerCase();
	return COLORS.find((value) => value === name) ?? null;
}

function shape(raw: string | undefined, route: readonly Coordinate[]) {
	switch (trimmedAsTheAppTrims(raw ?? '').toLowerCase()) {
		case 'yes':
			return 'loop';
		case 'no':
			return 'pointToPoint';
	}
	const first = route[0];
	const last = route.at(-1);
	if (first === undefined || last === undefined || route.length < 2) return null;
	return distanceMeters(first, last) <= CLOSING_TOLERANCE_METERS ? 'loop' : 'pointToPoint';
}

function website(raw: string | undefined): string | null {
	if (raw === undefined) return null;
	try {
		const url = new URL(trimmedAsTheAppTrims(raw));
		return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
	} catch {
		return null;
	}
}

export function trailFacts(tags: ReadonlyMap<string, string>, route: readonly Coordinate[]) {
	const credit = (key: string) => boundedText(tags.get(key), CREDIT_CHARACTERS);
	const paint = color(tags.get('osmc:symbol')?.split(':', 1)[0]) ?? color(tags.get('colour'));
	const reference = credit('ref');
	return {
		waymark: paint === null && reference === null ? null : { color: paint, reference },
		network: credit('network'),
		origin: credit('from'),
		destination: credit('to'),
		via: credit('via'),
		maintainer: credit('operator'),
		website: website(tags.get('website')),
		shape: shape(tags.get('roundtrip'), route)
	} as const;
}
