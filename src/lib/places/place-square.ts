import type { Catalog } from '#lib/general/catalog.ts';
// PlaceSquareFile.swift v2 and TrailPointQuery.swift, in classification
// order. The app groups several kinds under the same GPX symbol.
import type { Coordinate, Bounds } from '#lib/general/geodesy.ts';
import {
	PackedReader,
	PackedFileError,
	readScale,
	readPosition,
	stepped,
	unpackedBody,
	type Inflate
} from '#lib/tiles/packed-bytes.ts';

export const KINDS = [
	{
		key: 'natural',
		value: 'peak',
		label: 'Summit',
		message: 'summit',
		symbol: 'summit',
		icon: 'natural-peak--D08F55',
		areas: false
	},
	{
		key: 'natural',
		value: 'saddle',
		label: 'Saddle',
		message: 'saddle',
		symbol: 'summit',
		icon: 'natural-saddle--D08F55',
		areas: false
	},
	// Carto has no separate waterfall icon in the point table.
	{
		key: 'waterway',
		value: 'waterfall',
		label: 'Waterfall',
		message: 'waterfall',
		symbol: 'water',
		icon: 'natural-spring--7ABCEC',
		areas: false
	},
	{
		key: 'natural',
		value: 'spring',
		label: 'Spring',
		message: 'spring',
		symbol: 'water',
		icon: 'natural-spring--7ABCEC',
		areas: false
	},
	{
		key: 'amenity',
		value: 'drinking_water',
		label: 'Drinking water',
		message: 'drinkingWater',
		symbol: 'water',
		icon: 'amenity-drinking_water--734A08',
		areas: false
	},
	{
		key: 'tourism',
		value: 'alpine_hut',
		label: 'Alpine hut',
		message: 'alpineHut',
		symbol: 'shelter',
		icon: 'tourism-alpinehut--0092DA',
		areas: true
	},
	{
		key: 'tourism',
		value: 'wilderness_hut',
		label: 'Wilderness hut',
		message: 'wildernessHut',
		symbol: 'shelter',
		icon: 'tourism-wilderness_hut--0092DA',
		areas: true
	},
	{
		key: 'amenity',
		value: 'shelter',
		label: 'Shelter',
		message: 'shelter',
		symbol: 'shelter',
		icon: 'amenity-shelter--666666',
		areas: true
	},
	{
		key: 'tourism',
		value: 'viewpoint',
		label: 'Viewpoint',
		message: 'viewpoint',
		symbol: 'viewpoint',
		icon: 'tourism-viewpoint--734A08',
		areas: false
	},
	{
		key: 'tourism',
		value: 'camp_site',
		label: 'Campsite',
		message: 'campsite',
		symbol: 'camp',
		icon: 'tourism-camping--0092DA',
		areas: true
	},
	{
		key: 'amenity',
		value: 'parking',
		label: 'Parking',
		message: 'parking',
		symbol: 'parking',
		icon: 'amenity-parking--0092DA',
		areas: false
	}
] as const;
export interface Place extends Coordinate {
	readonly id: string;
	readonly box: Bounds;
	readonly kind: (typeof KINDS)[number];
	readonly name: string;
	readonly fallback?: (typeof KINDS)[number]['message'];
	readonly tags: ReadonlyMap<string, string>;
}

// Limit both the unpacked stream and what it can turn into. Strings are
// shared, even when the file uses the same long tag on thousands of pins.
const MAXIMUM_BYTES = 2_097_152;
const MAXIMUM_PLACES = 32768;
const MAXIMUM_STRINGS = 65536;
const MAXIMUM_TAGS = 32;
const MAXIMUM_TEXT = 4096;
const INT32_MAX = 2 ** 31 - 1;

function readTags(reader: PackedReader, strings: string[]): Map<string, string> {
	const tags = new Map<string, string>();
	for (let remaining = reader.readCount(MAXIMUM_TAGS); remaining > 0; remaining--) {
		const key = reader.readIndexedString(strings);
		const value = reader.readIndexedString(strings);
		if (value.length > MAXIMUM_TEXT || tags.has(key)) throw new PackedFileError('corrupt');
		tags.set(key, value);
	}
	return tags;
}
function readBox(reader: PackedReader, cursor: Coordinate, scale: number) {
	readPosition(reader, cursor, scale);
	const { latitude: south, longitude: west } = cursor;
	const north = south + reader.readCount(Math.min(INT32_MAX, 90 * scale) - south);
	const east = west + reader.readCount(Math.min(INT32_MAX, 180 * scale) - west);
	return {
		box: { south: south / scale, west: west / scale, north: north / scale, east: east / scale },
		latitude: Math.trunc((south + north) / 2) / scale,
		longitude: Math.trunc((east + west) / 2) / scale
	};
}
export async function decodePlaces(
	file: Uint8Array,
	inflate: Inflate,
	pause?: () => Promise<void> | undefined
): Promise<Place[]> {
	const reader = new PackedReader(await unpackedBody(file, 'OHPS', 2, inflate, MAXIMUM_BYTES));
	const scale = readScale(reader);
	const strings = reader.readStrings(MAXIMUM_STRINGS);
	const cursor = { latitude: 0, longitude: 0 };
	const places: Place[] = [];
	let id = 0;
	for (let remaining = reader.readCount(MAXIMUM_PLACES); remaining > 0; remaining--) {
		if (remaining % 128 === 0) {
			const turn = pause?.();
			if (turn) await turn;
		}
		const element = reader.readCount(2);
		id = stepped(id, reader.readStep());
		if (id <= 0) throw new PackedFileError('corrupt');
		const position = readBox(reader, cursor, scale);
		const tags = readTags(reader, strings);
		const kind = KINDS.find((k) => (element === 0 || k.areas) && tags.get(k.key) === k.value);
		const name = tags.get('name')?.trim() ?? '';
		if (kind)
			places.push({
				...position,
				id: String(element) + '/' + String(id),
				kind,
				tags,
				name: name.length > 0 ? name : kind.label,
				...(!name ? { fallback: kind.message } : {})
			});
	}
	if (!reader.isAtEnd) throw new PackedFileError('corrupt');
	return places;
}

/** Only the archive's missing-name fallback is a UI label. */
export function placeName(t: Catalog, place: Place): string {
	return place.fallback ? t[place.fallback] : place.name;
}
