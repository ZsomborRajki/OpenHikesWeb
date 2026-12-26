import { isCoordinate, type Coordinate } from '#lib/general/geodesy.ts';
import type { Fields } from '#lib/hikes/document-fields.ts';
import { rows, type Catalog } from '../mirror/catalog.ts';
import { check, fields, list, position } from '../mirror/checks.ts';
import { closest } from './near.ts';
import { accept, identifier, only, page, result, type Sign } from './page.ts';

export interface Publication {
	id: string;
	generation: string;
	authorID: string;
	authorName: string;
	publishedAt: number;
}

interface Listing extends Publication, Coordinate {
	title: string;
	hikeDate: string | null;
	distanceMeters: number;
	photoCount: number;
}

const columns = `id,generation,title,author_id AS authorID,author_name AS authorName,
 hike_date AS hikeDate,distance_meters AS distanceMeters,latitude,longitude,
 photo_count AS photoCount,published_at AS publishedAt`;
const live = '(verified_until IS NULL OR verified_until>unixepoch())';

// Keep the reference to each immutable generation private. Revalidate
// the whole response in one snapshot after any file or cursor work.
export class Snapshot {
	readonly db: Catalog;
	private readonly refs: { kind: string; id: string; generation: string }[] = [];
	constructor(db: Catalog) {
		this.db = db;
	}
	track<T extends { id: string; generation: string }>(
		row: T,
		kind: 'hikes' | 'contributions' = 'hikes'
	) {
		const { generation, ...value } = row;
		this.refs.push({ kind, generation, id: row.id });
		return value;
	}
	async current(now: () => number) {
		if (!this.refs.length) return true;
		const [answer] = await rows<{ count: number; expires: number | null }>(
			this.db,
			`
 WITH wanted AS (SELECT value->>'id' AS id,value->>'kind' AS kind,value->>'generation' AS generation FROM json_each(?))
 SELECT count(*) AS count,min(verified_until) AS expires FROM (
 SELECT verified_until FROM wanted CROSS JOIN hikes USING(id,generation) WHERE kind='hikes'
 UNION ALL SELECT verified_until FROM wanted CROSS JOIN contributions USING(id,generation) WHERE kind='contributions')`,
			JSON.stringify(this.refs)
		);
		return (
			answer?.count === this.refs.length && (answer.expires === null || answer.expires > now())
		);
	}
}

export function coordinate(value: unknown) {
	const point = position(fields(value));
	check(isCoordinate(point.latitude, point.longitude));
	return point;
}

export async function one(s: Snapshot, id: string) {
	const [row] = await rows<Listing>(
		s.db,
		`SELECT ${columns} FROM hikes WHERE id=? AND ${live}`,
		id
	);
	return row;
}

export async function near(s: Snapshot, body: Fields, sign: Sign) {
	only(body, 'latitude', 'longitude', 'radiusMeters', 'limit', 'cursor');
	const { latitude, longitude, radiusMeters } = body;
	accept(
		typeof latitude === 'number' &&
			typeof longitude === 'number' &&
			isCoordinate(latitude, longitude)
	);
	accept(typeof radiusMeters === 'number' && radiusMeters > 0 && radiusMeters <= 100000);
	const p = await page(body, ['near', latitude, longitude, radiusMeters], sign);
	const best = await closest(s.db, { latitude, longitude }, radiusMeters, p);
	const { items, next } = await result(best, p, (item) => item);
	const entries = await rows<Listing>(
		s.db,
		`SELECT ${columns} FROM hikes
 WHERE id IN (SELECT value FROM json_each(?)) AND ${live}`,
		JSON.stringify(items.map((r) => r.id))
	);
	return {
		items: items.map((item) => {
			const row = entries.find((r) => r.id === item.id);
			check(row?.generation === item.generation);
			return s.track(row);
		}),
		next
	};
}

export async function search(s: Snapshot, body: Fields, sign: Sign) {
	only(body, 'title', 'limit', 'cursor');
	const { title } = body;
	accept(
		typeof title === 'string' &&
			title.length <= 512 &&
			title.isWellFormed() &&
			!title.includes('\0')
	);
	const words = title.trim().split(/\s+/u);
	accept(words.length <= 32 && words[0] !== '');
	const query = words.map((word) => '"' + word.replaceAll('"', '""') + '"').join(' AND ');
	const p = await page(body, ['search', query], sign);
	const after = p.after;
	const entries = await rows<Listing>(
		s.db,
		`SELECT ${columns} FROM hikes
 WHERE search_id IN (SELECT rowid FROM hike_titles WHERE hike_titles MATCH ?) AND ${live}
 ${after ? 'AND (published_at<? OR (published_at=? AND id>?))' : ''}
 ORDER BY published_at DESC,id LIMIT ?`,
		query,
		...(after ? [after.order, after.order, after.id] : []),
		p.limit + 1
	);
	const { items, next } = await result(entries, p, (r) => ({ order: r.publishedAt, id: r.id }));
	return { items: items.map((row) => s.track(row)), next };
}

export async function outlines(s: Snapshot, body: Fields) {
	only(body, 'ids');
	accept(Array.isArray(body.ids) && body.ids.length <= 50);
	const ids = [...new Set(list(body.ids).map(identifier))];
	const entries = await rows<{ id: string; generation: string; outline: string | null }>(
		s.db,
		`SELECT id,generation,outline FROM hikes WHERE id IN (SELECT value FROM json_each(?)) AND ${live}`,
		JSON.stringify(ids)
	);
	const items = [];
	for (const id of ids) {
		const entry = entries.find((row) => row.id === id);
		if (!entry) continue;
		const { outline } = s.track(entry);
		const points = outline === null ? null : list(JSON.parse(outline));
		check(!points || (points.length >= 2 && points.length <= 128));
		items.push({ id, outline: points?.map(coordinate) ?? null });
	}
	return { items };
}
