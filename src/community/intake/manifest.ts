import { boundedText } from '#lib/general/bounded-text.ts';
import { isCoordinate, type Coordinate } from '#lib/general/geodesy.ts';
import { check, fields, required, list, position, json } from '../mirror/checks.ts';
import { credential } from './keys.ts';

interface Photo {
	rawDigest: string;
	coordinate: Coordinate | null;
}
export interface Manifest {
	kind: 'hike' | 'photos';
	author_name: string;
	email: string | null;
	listing: string | null;
	title: string | null;
	notes: string | null;
	day: string | null;
	route_digest: string | null;
	photos: string;
}

function exact(value: unknown, names: string[]) {
	const row = fields(value);
	check(Object.keys(row).length === names.length && names.every((k) => Object.hasOwn(row, k)));
	return row;
}
function text(value: unknown, max: number) {
	const result = required(value);
	check(result.isWellFormed() && result === boundedText(result, max));
	return result;
}
function fingerprint(value: unknown) {
	const result = required(value);
	check(credential(result));
	return result;
}
function photo(value: unknown): Photo {
	const p = exact(value, ['rawDigest', 'coordinate']);
	const coordinate =
		p.coordinate === null ? null : position(exact(p.coordinate, ['latitude', 'longitude']));
	check(coordinate === null || isCoordinate(coordinate.latitude, coordinate.longitude));
	return { rawDigest: fingerprint(p.rawDigest), coordinate };
}
function target(value: unknown) {
	const id = text(value, 255);
	check(!/[\s?#]/.test(id));
	if (id.startsWith('osm:') || id.includes('/'))
		check(/^osm:r\/[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id.slice(6))));
	return id;
}
function contact(value: unknown) {
	if (value === null) return null;
	const email = text(value, 254);
	check(
		email.length <= 254 && !/\p{C}/u.test(email) && /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(email)
	);
	return email;
}
function calendar(value: unknown) {
	if (value === null) return null;
	const day = text(value, 10);
	check(
		/^\d{4}-\d\d-\d\d$/.test(day) &&
			day > '0000-12-31' &&
			new Date(day).toISOString().startsWith(day)
	);
	return day;
}

export function decodeManifest(data: Uint8Array): Manifest {
	const m = exact(json(data), [
		'kind',
		'authorName',
		'email',
		'listing',
		'title',
		'notes',
		'day',
		'routeDigest',
		'photos'
	]);
	// CommunityPublisher.maximumPhotos, including pictures with no pin.
	const photos = list(m.photos);
	check(photos.length <= 36);
	const common = {
		author_name: text(m.authorName, 64),
		email: contact(m.email),
		day: calendar(m.day),
		photos: JSON.stringify(photos.map(photo))
	};
	if (m.kind === 'hike') {
		check(m.listing === null);
		return {
			...common,
			kind: 'hike',
			listing: null,
			title: text(m.title, 128),
			notes: m.notes === null ? null : text(m.notes, 4096),
			route_digest: fingerprint(m.routeDigest)
		};
	}
	check(
		m.kind === 'photos' &&
			photos.length > 0 &&
			m.notes === null &&
			m.title === null &&
			m.routeDigest === null
	);
	return {
		...common,
		kind: 'photos',
		listing: target(m.listing),
		title: null,
		notes: null,
		route_digest: null
	};
}

export function slots(item: Manifest) {
	const parts = new Map<number, string>();
	if (item.route_digest) parts.set(-1, item.route_digest);
	for (const [index, p] of (JSON.parse(item.photos) as Photo[]).entries())
		parts.set(index, p.rawDigest);
	return parts;
}
