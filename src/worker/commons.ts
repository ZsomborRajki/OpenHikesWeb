import {
	distanceMeters,
	isCoordinate,
	shortestLongitudeDelta,
	type Coordinate
} from '#lib/general/geodesy.ts';
import { arrayAt, numberAt, objectAt } from '#lib/hikes/document-fields.ts';
import { verified } from './photo-ticket.ts';
import { edgeCache } from './edge-cache.ts';
import { cacheName } from './private-lookup.ts';
import { revision, photograph } from './commons-credit.ts';
import { action, jpeg, metadata, type Wikimedia } from './wikimedia.ts';

const host = 'commons.wikimedia.org';

// CommonsPhotoQuery.swift. One search of at most 500 camera positions,
// one imageinfo batch of at most 50, regardless of the number of hits.
async function images(service: Wikimedia, selection: Record<string, string>) {
	const url = action(host, {
		...selection,
		prop: 'imageinfo',
		iiprop: 'url|mime|size|sha1|timestamp|extmetadata',
		iiurlwidth: '960',
		iiextmetadatafilter:
			'Artist|DateTimeOriginal|LicenseShortName|LicenseUrl|Restrictions|Copyrighted|License|Attribution'
	});
	const data = await metadata(service, url);
	const query = objectAt(data.query, 'images');
	const pages = arrayAt(query, 'pages', 'images').map((item) => objectAt(item, 'page'));
	return { query, pages };
}

async function namedPage(service: Wikimedia, name: string) {
	const titles = 'File:' + name;
	const { pages, query } = await images(service, { titles });
	const [page] = pages;
	if (!page || pages.length !== 1) throw new Error('Incomplete file response');
	if (page.title === titles) return page;
	const pairs = arrayAt(query, 'normalized', 'images');
	const pair = objectAt(pairs[0], 'normalization');
	if (pairs.length !== 1 || pair.from !== titles || pair.to !== page.title)
		throw new Error('Unmatched file');
	return page;
}

export async function namedPhoto(service: Wikimedia, name: string) {
	return photograph(service, await namedPage(service, name));
}

// Commons publishes a checksum for the original JPEG only. The thumbnail
// server re-encodes derivatives and supplies their own generation time.
async function matchesOriginal(service: Wikimedia, bytes: ArrayBuffer, sha1: string) {
	const digest = await service.subtle.digest('SHA-1', bytes);
	return (
		Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('') ===
		sha1
	);
}

// A Commons URL can change hands. Verify after the download, since a
// replacement between a check and the download could carry another license.
async function confirmed(
	service: Wikimedia,
	claim: NonNullable<Awaited<ReturnType<typeof verified>>>
) {
	const { url, file, fingerprint } = claim;
	const download = await jpeg(service, url);
	const current = await revision(service, await namedPage(service, file.replaceAll('_', ' ')));
	if (current?.fingerprint !== fingerprint) return null;
	if (claim.unscaled) {
		if (!(await matchesOriginal(service, download.picture.bytes, current.sha1))) return null;
	} else if (download.modified === null || !(Date.parse(download.modified) >= current.uploaded)) {
		throw new Error('Unconfirmed thumbnail');
	}
	return download.picture;
}

export async function picture(service: Wikimedia, path: string) {
	const claim = await verified(service, path);
	if (!claim) return { status: 404, problem: 'notFound' };
	const { url, fingerprint, expires } = claim;
	const scope = 'jpeg-v2';
	const cache = edgeCache(
		service,
		scope,
		await cacheName(service.subtle, service.secret, [url.href, fingerprint], scope)
	);
	const entry = await cache.read();
	if (service.now() >= expires) return { status: 404, problem: 'notFound' };
	if (entry && 'picture' in entry && entry.picture.mime === 'image/jpeg') return entry;
	const photo = await confirmed(service, claim);
	if (!photo) return { status: 409, problem: 'photoChanged' };
	if (service.now() >= expires) return { status: 404, problem: 'notFound' };
	const result = { status: 200, picture: photo } as const;
	await cache.save(result, 86400);
	return service.now() >= expires ? { status: 404, problem: 'notFound' } : result;
}

interface Candidate extends Coordinate {
	readonly id: number;
}

function candidate(value: unknown) {
	const hit = objectAt(value, 'hit');
	const id = numberAt(hit, 'pageid', 'hit', 1);
	const latitude = numberAt(hit, 'lat', 'hit', -90);
	const longitude = numberAt(hit, 'lon', 'hit', -180);
	if (!isCoordinate(latitude, longitude) || !Number.isSafeInteger(id))
		throw new Error('Malformed position');
	return { id, latitude, longitude };
}

// Give each part of the square a turn before filling from the nearest
// hits. One busy viewpoint should not use the whole imageinfo batch.
function spread(hits: readonly unknown[], center: Coordinate) {
	const selected = new Map<number, Candidate>();
	const extra: Candidate[] = [];
	const cells = new Set<string>();
	for (const hit of hits) {
		const point = candidate(hit);
		if (distanceMeters(center, point) > 4500) continue;
		const x = Math.floor(shortestLongitudeDelta(point.longitude - center.longitude) * 100);
		const y = Math.floor((point.latitude - center.latitude) * 100);
		const cell = String(x) + ',' + String(y);
		if (cells.has(cell)) extra.push(point);
		else selected.set(point.id, point);
		cells.add(cell);
		if (selected.size === 50) return selected;
	}
	for (const point of extra) {
		selected.set(point.id, point);
		if (selected.size === 50) break;
	}
	return selected;
}

async function resolvePhotos(service: Wikimedia, hits: Map<number, Candidate>) {
	if (!hits.size) return [];
	const { pages } = await images(service, { pageids: [...hits.keys()].join('|') });
	const photos = [];
	for (const page of pages) {
		const id = numberAt(page, 'pageid', 'image', 1);
		const hit = hits.get(id);
		if (!hit) throw new Error('Unexpected image');
		hits.delete(id);
		const photo = await photograph(service, page);
		if (photo) photos.push({ ...hit, ...photo });
	}
	if (hits.size) throw new Error('Incomplete batch');
	return photos;
}

export async function photos(service: Wikimedia, center: Coordinate) {
	const url = action(host, {
		list: 'geosearch',
		gsnamespace: '6',
		gsprimary: 'primary',
		gscoord: String(center.latitude) + '|' + String(center.longitude),
		gsradius: '4500',
		gslimit: '500'
	});
	const query = objectAt((await metadata(service, url)).query, 'search');
	return {
		photos: await resolvePhotos(service, spread(arrayAt(query, 'geosearch', 'search'), center))
	};
}
