// The edge is only a byte store. Even a cache hit requires a current
// manifest and, for attached photos, a current parent. No client names a key.
import { MAXIMUM_DOCUMENT_BYTES } from '#lib/hikes/share-document.ts';
import { rows, type Catalog } from './catalog.ts';
import { check, fields, list, string } from './checks.ts';
import { checkedKey } from './files.ts';
import type { Kind } from './publications.ts';

export interface Edge {
	db: Catalog;
	now(): number;
	digest(data: Uint8Array): Promise<string>;
	match(key: string, limit: number): Promise<{ data: Uint8Array; expires: number } | null>;
	read(key: string, limit: number): Promise<Uint8Array>;
	put(key: string, bytes: Uint8Array, expires: number): Promise<void>;
	forget(key: string): Promise<void>;
}

interface Request {
	kind: Kind;
	id: string;
	generation: string;
	photo?: { index: number; width: number };
}

interface Visible {
	route_key: string | null;
	photos: string;
	expires: number;
}

async function current(db: Catalog, request: Request) {
	const query =
		request.kind === 'hikes'
			? `SELECT route_key,photos,coalesce(verified_until,unixepoch()+60) AS expires
 FROM hikes WHERE id=? AND generation=? AND (verified_until IS NULL OR verified_until>unixepoch())`
			: `SELECT NULL AS route_key,c.photos,
 min(coalesce(c.verified_until,unixepoch()+60),coalesce(h.verified_until,unixepoch()+60)) AS expires
 FROM contributions c LEFT JOIN hikes h ON c.hike_id=h.id
 WHERE c.id=? AND c.generation=? AND (c.verified_until IS NULL OR c.verified_until>unixepoch())
 AND (c.hike_id IS NULL OR (h.id IS NOT NULL AND (h.verified_until IS NULL OR h.verified_until>unixepoch())))`;
	const [row] = await rows<Visible>(db, query, request.id, request.generation);
	if (!row) return null;
	const { photo, generation } = request;
	if (!photo) {
		if (!row.route_key) return null;
		check(row.route_key === generation + '/route.json');
		return { key: checkedKey(generation, row.route_key), expires: row.expires, digest: null };
	}
	check(
		Number.isInteger(photo.index) &&
			photo.index >= 0 &&
			(photo.width === 320 || photo.width === 1280)
	);
	const entry = list(JSON.parse(row.photos))[photo.index];
	if (!entry) return null;
	const variant = fields(fields(entry)[photo.width === 320 ? 'small' : 'large']);
	const key = checkedKey(generation, string(variant.key));
	check(key === generation + '/' + String(photo.index) + '-' + String(photo.width) + '.jpg');
	return { key, expires: row.expires, digest: string(variant.digest) };
}

interface Item {
	key: string;
	expires: number;
	digest: string | null;
}
function byteLimit(item: Item) {
	return item.digest === null ? MAXIMUM_DOCUMENT_BYTES : 16 * 1024 * 1024;
}

async function decode<T>(edge: Edge, item: Item, data: Uint8Array, read: (bytes: Uint8Array) => T) {
	const limit = byteLimit(item);
	check(data.length > 0 && data.length <= limit);
	if (item.digest !== null) check((await edge.digest(data)) === item.digest);
	return read(data);
}

async function load<T>(edge: Edge, item: Item, began: number, read: (bytes: Uint8Array) => T) {
	const limit = byteLimit(item);
	const expires = Math.min(began + 60, item.expires);
	const hit = fresh(await edge.match(item.key, limit), edge.now());
	if (hit) {
		try {
			const value = await decode(edge, item, hit.data, read);
			return { value, expires: Math.min(expires, hit.expires) };
		} catch (error) {
			await edge.forget(item.key);
			// A bad route can recover from its small origin copy. Never read a
			// second full-sized photo into the same invocation on a digest failure.
			if (item.digest !== null) throw error;
		}
	}
	const data = await edge.read(item.key, limit);
	if (!data.length) return { empty: true as const, expires };
	const value = await decode(edge, item, data, read);
	if (edge.now() < expires) await edge.put(item.key, data, expires);
	return { empty: false as const, value, expires };
}

// Admit bytes only once the consumer has checked the document against its
// listing. A final manifest lookup protects even a slow read or cache fill.
export async function visibleValue<T>(
	edge: Edge,
	request: Request,
	read: (bytes: Uint8Array) => T
) {
	const began = edge.now();
	const item = await current(edge.db, request);
	if (!item) return null;
	const loaded = await load(edge, item, began, read);
	const live = await current(edge.db, request);
	if (live?.key !== item.key || edge.now() >= Math.min(loaded.expires, live.expires)) {
		await edge.forget(item.key);
		return null;
	}
	check(!loaded.empty);
	return loaded.value;
}

export function visibleFile(edge: Edge, request: Request) {
	return visibleValue(
		edge,
		request,
		(data) =>
			new Response(new Uint8Array(data), {
				headers: {
					'Cache-Control': 'private, no-store',
					'Content-Type': request.photo ? 'image/jpeg' : 'application/json'
				}
			})
	);
}

function fresh(entry: { data: Uint8Array; expires: number } | null, now: number) {
	return entry && entry.expires > now ? entry : null;
}
