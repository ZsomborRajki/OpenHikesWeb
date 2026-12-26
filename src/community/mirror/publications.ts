// CommunitySchema (OpenHikes 655b33a). Only a fresh publication lookup
// can supply a submission name. Query results are hints, never authority.
import { boundedText, boundedTitle, trimmedAsTheAppTrims } from '#lib/general/bounded-text.ts';
import { isRepresentable } from '#lib/general/geodesy.ts';
import { decodeCoordinates } from '#lib/hikes/polyline.ts';
import type { Fields } from '#lib/hikes/document-fields.ts';
import { check, fields, json, list, number, position, required, string } from './checks.ts';
import { routeBytes } from './route.ts';

export type Kind = 'hikes' | 'contributions';
const schema = {
	hikes: {
		publication: 'CommunityHike',
		reference: 'submission',
		submission: 'CommunityHikeSubmission',
		details: ['title', 'location', 'hikeDate'],
		content: ['route', 'routeOutline', 'trackDescription']
	},
	contributions: {
		publication: 'CommunityPhotoContribution',
		reference: 'photoSubmission',
		submission: 'CommunityPhotoSubmission',
		details: ['listing'],
		content: ['takenOn', 'listing']
	}
};

export interface Asset {
	downloadURL: string;
	fileChecksum: string;
	size: number;
}

export interface Source {
	post(path: 'records/query' | 'records/lookup', body: Fields): Promise<unknown>;
	// Only authenticated CloudKit assets. The adapter enforces the byte cap
	// while streaming and rejects a failed CloudKit checksum.
	verifiedBytes(asset: Asset, limit: number): Promise<Uint8Array>;
	// Fresh proof from the asset itself. Reject if unavailable or if
	// the host cannot establish both the byte count and checksum.
	probe(asset: Asset): Promise<{ size: number; fileChecksum: string }>;
	authorID(creator: string): Promise<string>;
}

function name(raw: unknown) {
	const id = required(raw);
	check(!id.startsWith('web-') && !id.startsWith('osm:') && id.length <= 255);
	return id;
}

export async function discover(source: Source, kind: Kind, continuationMarker: string | null) {
	const recordType = schema[kind].publication;
	const result = fields(
		await source.post('records/query', {
			query: { recordType, sortBy: [{ fieldName: 'publishedAt', ascending: false }] },
			desiredKeys: ['publishedAt'],
			resultsLimit: 100,
			...(continuationMarker ? { continuationMarker } : {})
		})
	);
	check(!result.serverErrorCode);
	const ids = list(result.records).map((row) => {
		const record = fields(row);
		check(record.recordType === recordType && !record.serverErrorCode);
		return name(record.recordName);
	});
	const next = result.continuationMarker ?? null;
	return { ids, next: next === null ? null : required(next) };
}

function missing(record: Fields, type: string) {
	if (record.serverErrorCode === 'NOT_FOUND') {
		check(
			record.fields === undefined && (record.recordType === undefined || record.recordType === type)
		);
		return true;
	}
	check(!record.serverErrorCode && !record.deleted && record.recordType === type);
	return false;
}

// Validate the entire correspondence before acting on even one deletion.
// CloudKit can return mixed item outcomes in a different order.
export async function screening(source: Source, kind: Kind, ids: string[]) {
	const records = ids.map((id) => ({ recordName: name(id) }));
	const response = fields(
		await source.post('records/lookup', { records, desiredKeys: ['publishedAt'] })
	);
	check(!response.serverErrorCode);
	const pending = new Set(ids);
	const results = new Map<string, 'missing' | 'present' | 'uncertain'>();
	for (const item of list(response.records)) {
		const record = fields(item);
		const id = required(record.recordName);
		check(pending.delete(id));
		try {
			results.set(id, missing(record, schema[kind].publication) ? 'missing' : 'present');
		} catch {
			results.set(id, 'uncertain');
		}
	}
	check(pending.size === 0);
	return results;
}

async function lookup(source: Source, type: string, id: string, keys: string[]) {
	const response = fields(
		await source.post('records/lookup', { records: [{ recordName: id }], desiredKeys: keys })
	);
	check(!response.serverErrorCode);
	const rows = list(response.records);
	check(rows.length === 1);
	const record = fields(rows[0]);
	check(record.recordName === id);
	if (missing(record, type)) return null;
	const raw = fields(record.fields);
	const values: Record<string, unknown> = {};
	for (const key of keys) if (raw[key] !== undefined) values[key] = fields(raw[key]).value;
	return { revision: required(record.recordChangeTag), values, created: record.created };
}

function asset(raw: unknown, limit: number) {
	const item = fields(raw);
	const size = number(item.size);
	check(Number.isSafeInteger(size) && size > 0 && size <= limit);
	const downloadURL = required(item.downloadURL);
	check(new URL(downloadURL).protocol === 'https:');
	return { size, downloadURL, fileChecksum: required(item.fileChecksum) };
}

export async function read(source: Source, file: Asset) {
	const bytes = await source.verifiedBytes(file, file.size);
	check(bytes.length === file.size);
	return bytes;
}

async function pins(source: Source, file: Asset | null, count: number) {
	if (!file) return Array.from({ length: count }, () => null);
	const values = list(json(await read(source, file)));
	check(values.length === count);
	return values.map((item) => {
		const raw = fields(item);
		number(raw.capturedAt);
		if ((raw.latitude ?? null) === null && (raw.longitude ?? null) === null) return null;
		const coordinate = position(raw);
		check(isRepresentable(coordinate));
		return coordinate;
	});
}

function day(raw: unknown) {
	const result = new Date(number(raw)).toISOString().slice(0, 10);
	check(/^\d{4}-\d{2}-\d{2}$/.test(result));
	return result;
}

function optionalDay(value: unknown) {
	return value === undefined ? null : day(value);
}

function details(kind: Kind, p: Fields, s: Fields) {
	if (kind === 'hikes') {
		const title = boundedTitle(string(p.title));
		const start = position(fields(p.location));
		check(title !== null && isRepresentable(start));
		const outline = decodeCoordinates(string(s.routeOutline ?? ''), 128, 1e5);
		return {
			kind,
			title,
			...start,
			date: optionalDay(p.hikeDate),
			route: asset(s.route, routeBytes),
			notes: boundedText(string(s.trackDescription ?? ''), 4096),
			outline:
				outline && outline.length >= 2 && outline.every(isRepresentable)
					? JSON.stringify(outline)
					: null
		} as const;
	}
	const target = required(p.listing);
	check(target === s.listing);
	const relation = /^osm:r\/([1-9]\d*)$/.exec(target);
	const osm = relation ? Number(relation[1]) : null;
	check(osm === null || Number.isSafeInteger(osm));
	return {
		kind,
		osm,
		hike: relation ? null : name(target),
		date: optionalDay(s.takenOn)
	} as const;
}

// A submission can be absent or unreadable without the publication
// being gone. Only the exact public record's NOT_FOUND returns null.
export async function publication(source: Source, kind: Kind, id: string) {
	const type = schema[kind];
	const row = await lookup(source, type.publication, name(id), [
		type.reference,
		'authorID',
		'authorName',
		'photoCount',
		'publishedAt',
		...type.details
	]);
	if (!row) return null;
	const p = row.values;
	const submission = name(fields(p[type.reference]).recordName);
	const creator = required(trimmedAsTheAppTrims(string(p.authorID)));
	const author = required(await source.authorID(creator));
	check(author !== creator);
	const credit = boundedText(string(p.authorName ?? ''), 64) ?? '';
	const published = Math.floor(
		number(p.publishedAt === undefined ? fields(row.created).timestamp : p.publishedAt) / 1000
	);
	const upload = await lookup(source, type.submission, submission, [
		'photos',
		'photoPins',
		...type.content
	]);
	check(upload !== null);
	const s = upload.values;
	const photos = list(s.photos ?? []);
	const count = photos.length;
	check(count <= 36 && (kind === 'hikes' || count > 0));
	check(p.photoCount === undefined || p.photoCount === count);
	const pinFile = s.photoPins === undefined ? null : asset(s.photoPins, 65536);
	const coordinates = await pins(source, pinFile, count);
	return {
		id,
		submission,
		author,
		credit,
		published,
		publication: row.revision,
		revision: upload.revision,
		details: details(kind, p, s),
		pinFile,
		coordinates,
		photos: photos.map((photo) => asset(photo, 16 * 1024 * 1024))
	};
}

export type Publication = NonNullable<Awaited<ReturnType<typeof publication>>>;

// Download URLs expire, and can contain credentials. Compare the stable
// asset descriptors and ordered pins. Keep only a digest in the database.
export function fingerprint(item: Publication) {
	return new TextEncoder().encode(
		JSON.stringify(item, (key, value: unknown) => (key === 'downloadURL' ? undefined : value))
	);
}
