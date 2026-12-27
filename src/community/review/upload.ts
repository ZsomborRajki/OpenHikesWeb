import { parseShareDocument } from '#lib/hikes/share-document.ts';
import { slots } from '../intake/manifest.ts';
import { Problem, verified, type Draft } from '../intake/parts.ts';
import { rows } from '../mirror/catalog.ts';
import { check } from '../mirror/checks.ts';
import type { Review } from './decisions.ts';
import type { Coordinate } from '#lib/general/geodesy.ts';

interface Submission extends Draft {
	author_id: string;
}
interface Receipt {
	slot: number;
	stored_digest: string;
	raw_digest: string;
}
export async function openReview(env: Review, id: string) {
	const closed = await rows(env.db, 'SELECT 1 FROM web_events WHERE submission_id=? LIMIT 1', id);
	if (closed.length) throw new Problem(409);
}
export async function upload(env: Review, id: string) {
	await openReview(env, id);
	const [item] = await rows<Submission>(
		env.waiting.db,
		`SELECT s.* FROM submissions s JOIN notices n ON s.id=n.submission_id WHERE s.id=?`,
		id
	);
	if (!item) throw new Problem(409);
	const receipts = await rows<Receipt>(
		env.waiting.db,
		'SELECT slot,stored_digest,raw_digest FROM receipts WHERE submission_id=? ORDER BY slot',
		id
	);
	const expected = slots(item);
	check(
		receipts.length === expected.size &&
			receipts.every((r) => expected.get(r.slot) === r.raw_digest)
	);
	const proof = await env.digest(new TextEncoder().encode(JSON.stringify([id, receipts])));
	const photos = JSON.parse(item.photos) as { coordinate: Coordinate | null }[];
	const read = (slot: number) => {
		const receipt = receipts.find((r) => r.slot === slot);
		if (!receipt) throw new Problem(404);
		return verified(env.waiting.files, id, slot, receipt.stored_digest);
	};
	return { item, proof, photos, read };
}
export type Upload = Awaited<ReturnType<typeof upload>>;

export async function line(draft: Upload) {
	if (draft.item.kind === 'photos') return null;
	const parsed = parseShareDocument(
		new TextDecoder('utf-8', { fatal: true }).decode(await draft.read(-1))
	);
	check(
		parsed.ok && parsed.hike.title === draft.item.title && parsed.hike.notes === draft.item.notes
	);
	return parsed;
}
