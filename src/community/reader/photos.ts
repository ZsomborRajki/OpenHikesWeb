import type { Fields } from '#lib/hikes/document-fields.ts';
import { rows } from '../mirror/catalog.ts';
import { fields, list } from '../mirror/checks.ts';
import { visibleFile, type Edge } from '../mirror/visibility.ts';
import { type Snapshot, coordinate, one, type Publication } from './listings.ts';
import {
	accept,
	decode,
	encode,
	identifier,
	only,
	page,
	result,
	type Page,
	type Sign
} from './page.ts';

interface SetRow extends Publication {
	photos: string;
	takenOn: string | null;
}

export function photoSetID(
	kind: 'hikes' | 'contributions',
	row: { id: string; generation: string }
) {
	return encode([kind, row.id, row.generation]);
}

function photoSet(s: Snapshot, row: SetRow, kind: 'hikes' | 'contributions') {
	const { authorID, authorName, publishedAt, takenOn, photos } = s.track(row, kind);
	return {
		id: photoSetID(kind, row),
		authorID,
		authorName,
		publishedAt,
		takenOn,
		photos: list(JSON.parse(photos)).map((item) => {
			const { coordinate: pin } = fields(item);
			return { coordinate: pin === null ? null : coordinate(pin) };
		})
	};
}

export async function picture(edge: Edge, token: string, slot: string, width: string) {
	const parts = decode(token);
	const [kind, name, generation] = parts;
	accept(parts.length === 3 && (kind === 'hikes' || kind === 'contributions'));
	const id = identifier(name);
	accept(typeof generation === 'string' && /^[a-f0-9]{32}$/.test(generation));
	accept(/^(?:0|[1-9]|[12]\d|3[0-5])$/.test(slot) && (width === '320' || width === '1280'));
	return visibleFile(edge, {
		kind,
		id,
		generation,
		photo: { index: Number(slot), width: Number(width) }
	});
}

async function author(s: Snapshot, id: string) {
	const [row] = await rows<SetRow>(
		s.db,
		`SELECT id,generation,author_id AS authorID,author_name AS authorName,
 published_at AS publishedAt,hike_date AS takenOn,photos FROM hikes
 WHERE id=? AND photo_count>0 AND (verified_until IS NULL OR verified_until>unixepoch())`,
		id
	);
	return row ? photoSet(s, row, 'hikes') : null;
}

export async function photos(s: Snapshot, body: Fields, sign: Sign) {
	only(body, 'listing', 'cursor', 'limit');
	const listing = identifier(body.listing);
	const relation = /^osm:r\/([1-9]\d*)$/.exec(listing);
	const target = relation ? Number(relation[1]) : listing;
	accept(relation ? Number.isSafeInteger(target) : !listing.startsWith('osm:'));
	const p = await page(body, ['photos', listing], sign);
	if (!relation) {
		const parent = await one(s, listing);
		if (!parent) return null;
		s.track(parent);
	}
	const first = !relation && !p.after ? await author(s, listing) : null;
	const limit = p.limit - Number(first !== null);
	const sets = await contributions(s, target, p, limit);
	if (first && limit === 0)
		return { items: [first], next: sets.length ? await p.next({ id: 'owner', order: 0 }) : null };
	const { items, next } = await result(sets, { ...p, limit }, (r) => ({
		order: r.publishedAt,
		id: 'c:' + r.id
	}));
	const rest = items.map((row) => photoSet(s, row, 'contributions'));
	return { items: first ? [first, ...rest] : rest, next };
}

function contributions(s: Snapshot, target: string | number, p: Page, limit: number) {
	// An owner's cursor precedes every contribution, even one whose
	// publication name and date are identical to the owner's.
	const after = p.after?.id.startsWith('c:') ? p.after : null;

	return rows<SetRow>(
		s.db,
		`SELECT id,generation,author_id AS authorID,author_name AS authorName,
 published_at AS publishedAt,taken_on AS takenOn,photos FROM contributions
 WHERE ${typeof target === 'number' ? 'osm_relation' : 'hike_id'}=? AND (verified_until IS NULL OR verified_until>unixepoch())
 ${after ? 'AND (published_at<? OR (published_at=? AND id>?))' : ''}
 ORDER BY published_at DESC,id LIMIT ?`,
		target,
		...(after ? [after.order, after.order, after.id.slice(2)] : []),
		limit + 1
	);
}
