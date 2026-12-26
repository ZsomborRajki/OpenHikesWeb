import { rows, type Catalog } from '../mirror/catalog.ts';
import { check } from '../mirror/checks.ts';
import type { Images } from '../mirror/files.ts';
import { publicRoute } from '../mirror/route.ts';
import { digest } from './keys.ts';
import { slots, type Manifest } from './manifest.ts';

export interface Part {
	bytes: Uint8Array;
	rawDigest: string;
	storedDigest: string;
}
export interface WaitingFiles {
	get(key: string): Promise<Part | null>;
	create(key: string, part: Part): Promise<boolean>;
	erasePrefix(prefix: string): Promise<void>;
}
export interface Storage {
	files: WaitingFiles;
	db: Catalog;
	images: Images;
	now(): number;
}

export class Problem extends Error {
	status: number;
	constructor(status: number) {
		super();
		this.status = status;
	}
}

export const photoBytes = 16 * 1024 * 1024;
function name(id: string, slot: number) {
	check(/^web-[0-9a-f]{64}$/.test(id) && Number.isInteger(slot) && slot >= -1 && slot < 36);
	return id + '/' + String(slot);
}
async function intact(part: Part) {
	check((await digest(part.bytes)) === part.storedDigest);
	return part.bytes;
}
export async function verified(
	files: WaitingFiles,
	id: string,
	slot: number,
	storedDigest: string
) {
	const part = await files.get(name(id, slot));
	check(part?.storedDigest === storedDigest);
	return intact(part);
}

export interface Draft extends Manifest {
	id: string;
	created_at: number;
}
// Leave room for a title correction, including JSON escaping.
const titleReserve = 512 * 6;
async function sanitize(
	env: Storage,
	draft: Draft,
	slot: number,
	raw: Uint8Array,
	reserve = titleReserve
) {
	try {
		if (slot === -1) {
			check(draft.title !== null);
			return publicRoute(
				raw,
				{
					title: draft.title,
					sharedBy: draft.author_name,
					date: draft.day ?? '0001-01-01',
					notes: draft.notes
				},
				draft.created_at,
				reserve
			).data;
		}
		const image = await env.images.jpeg(raw, 1600);
		check(
			image.length <= photoBytes &&
				image[0] === 255 &&
				image[1] === 216 &&
				image.at(-2) === 255 &&
				image.at(-1) === 217
		);
		return image;
	} catch {
		throw new Problem(422);
	}
}

const open = `EXISTS (SELECT 1 FROM submissions WHERE id=? AND created_at+86400>unixepoch()
 AND NOT EXISTS (SELECT 1 FROM notices WHERE submission_id=id)
 AND NOT EXISTS (SELECT 1 FROM decisions WHERE submission_id=id))`;

export async function writePart(env: Storage, draft: Draft, slot: number, raw: Uint8Array) {
	const key = name(draft.id, slot);
	const rawDigest = await digest(raw);
	if (slots(draft).get(slot) !== rawDigest) throw new Problem(409);
	// A retry after object loss must reproduce the original sanitized bytes.
	const [prior] = await rows<Receipt>(
		env.db,
		'SELECT * FROM receipts WHERE submission_id=? AND slot=?',
		draft.id,
		slot
	);
	if (prior) check(prior.raw_digest === rawDigest);
	// Before the title reserve, a route could occupy the entire share limit.
	// Only its existing receipt can authorize restoring that earlier projection.
	const previous = prior && slot === -1 ? await sanitize(env, draft, slot, raw, 0) : null;
	const bytes =
		previous && (await digest(previous)) === prior?.stored_digest
			? previous
			: await sanitize(env, draft, slot, raw);
	const storedDigest = await digest(bytes);
	if (prior) check(prior.stored_digest === storedDigest);
	const live = await rows(env.db, 'SELECT 1 WHERE ' + open, draft.id);
	if (!live.length || env.now() >= draft.created_at + 86400) throw new Problem(410);
	await env.files.create(key, { bytes, rawDigest, storedDigest });
	if (!(await recover(env, draft.id, slot, rawDigest))) throw new Problem(503);
}

interface Receipt {
	slot: number;
	raw_digest: string;
	stored_digest: string;
}
async function recover(env: Storage, id: string, slot: number, raw: string) {
	const part = await env.files.get(name(id, slot));
	if (!part) return false;
	check(part.rawDigest === raw);
	await intact(part);
	await rows(
		env.db,
		`INSERT INTO receipts SELECT ?,?,?,? WHERE ${open}
 AND NOT EXISTS (SELECT 1 FROM receipts WHERE submission_id=? AND slot=?)`,
		id,
		slot,
		raw,
		part.storedDigest,
		id,
		id,
		slot
	);
	const [receipt] = await rows<Receipt>(
		env.db,
		'SELECT * FROM receipts WHERE submission_id=? AND slot=?',
		id,
		slot
	);
	check(receipt?.stored_digest === part.storedDigest && receipt.raw_digest === raw);
	return true;
}

// A lost create reply leaves no SQL receipt. Recover the proof from the
// immutable object itself before asking the hiker for another copy.
export async function missingParts(env: Storage, draft: Draft) {
	const receipts = await rows<Receipt>(
		env.db,
		'SELECT * FROM receipts WHERE submission_id=?',
		draft.id
	);
	const missing: number[] = [];
	for (const [slot, raw] of slots(draft)) {
		const receipt = receipts.find((r) => r.slot === slot);
		if (!receipt) {
			if (!(await recover(env, draft.id, slot, raw))) missing.push(slot);
		} else {
			check(receipt.raw_digest === raw);
			const part = await env.files.get(name(draft.id, slot));
			if (!part) missing.push(slot);
			else {
				check(part.rawDigest === raw && part.storedDigest === receipt.stored_digest);
				await intact(part);
			}
		}
	}
	return missing;
}
