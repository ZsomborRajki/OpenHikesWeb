// The edge is only a byte store. Even a cache hit requires a current
// manifest and, for attached photos, a current parent. No client names a key.
import { rows, type Catalog } from './catalog.ts';
import { check, fields, list, string } from './checks.ts';
import { checkedKey } from './files.ts';
import type { Kind } from './publications.ts';

interface Edge {
	db: Catalog;
	now(): number;
	match(key: string): Promise<{ data: Uint8Array; expires: number } | null>;
	read(key: string): Promise<Uint8Array>;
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
	if (!photo)
		return row.route_key
			? { key: checkedKey(generation, row.route_key), expires: row.expires }
			: null;
	check(
		Number.isInteger(photo.index) &&
			photo.index >= 0 &&
			(photo.width === 320 || photo.width === 1280)
	);
	const entry = list(JSON.parse(row.photos))[photo.index];
	if (!entry) return null;
	const variant = fields(fields(entry)[photo.width === 320 ? 'small' : 'large']);
	return { key: checkedKey(generation, string(variant.key)), expires: row.expires };
}

async function load(edge: Edge, item: { key: string; expires: number }, began: number) {
	const cached = await edge.match(item.key);
	const hit = cached && cached.expires > edge.now() ? cached : null;
	const expires = Math.min(began + 60, item.expires, hit?.expires ?? Infinity);
	const data = hit?.data ?? (await edge.read(item.key));
	if (!data.length) return null;
	if (!hit && edge.now() < expires) await edge.put(item.key, data, expires);
	return { data, expires };
}

export async function visibleFile(edge: Edge, request: Request) {
	const began = edge.now();
	const item = await current(edge.db, request);
	if (!item) return null;
	const loaded = await load(edge, item, began);
	if (!loaded) {
		await edge.forget(item.key);
		return null;
	}
	const { data, expires } = loaded;
	const live = await current(edge.db, request);
	if (live?.key !== item.key || edge.now() >= Math.min(expires, live.expires)) {
		await edge.forget(item.key);
		return null;
	}
	return new Response(new Uint8Array(data), {
		headers: {
			'Cache-Control': 'private, no-store',
			'Content-Type': request.photo ? 'image/jpeg' : 'application/json'
		}
	});
}
