//
// Sharing a hike without an account: PUT /api/hikes/<id> saves its document,
// and DELETE stops the link. Both carry the link's key (`link-key.ts`) as
// `Authorization: Bearer <key>`, which only the phone that made the link has.
//
// Anyone can make a key, so what an address may write is bounded: the
// document has to be one the viewer would show, no longer than one may be,
// and only so many arrive from one network in a minute. What is kept is the
// document written again from what was checked, so nothing else a request
// carries is stored.
//

import { MAXIMUM_DOCUMENT_BYTES, parseShareDocument } from '#lib/hikes/share-document.ts';
import { spend, type Failure, type RateLimiter } from './budget.ts';
import { linkIdOf, type Digest } from '#lib/hikes/link-id.ts';
import { linkKeyOf } from './link-key.ts';
import {
	saveLink,
	stopLink,
	STORE_RETRY_SECONDS,
	type LinkBucket,
	type SaveOutcome
} from './link-store.ts';

export interface WriterDependencies {
	readonly links: LinkBucket;
	readonly limiter: RateLimiter;
	readonly digest: Digest;
}

/** What a write came to: a status, why it was refused, and when to try again. */
type WriteAnswer = Failure | { readonly status: number };

/**
 * What each write takes of the limit in `wrangler.jsonc`, which is 60 a
 * minute: ten hikes shared, or sixty stopped. A stop costs little and is what
 * a hiker must always be able to do, and deleting many hikes at once stops
 * all their links.
 */
const SAVE_COST = 6;
const STOP_COST = 1;

const SAVED: Record<SaveOutcome, WriteAnswer> = {
	created: { status: 201 },
	unchanged: { status: 200 },
	stopped: { status: 410, problem: 'stopped' },
	taken: { status: 409, problem: 'taken' }
};

/** Saves or stops the link `id`, as `request` asks. */
export async function writeLink(
	id: string,
	request: Request,
	dependencies: WriterDependencies
): Promise<WriteAnswer> {
	const key = linkKeyOf(request.headers);
	if (key === null || (await linkIdOf(key, dependencies.digest)) !== id) {
		return { status: 403, problem: 'forbidden' };
	}
	const isStop = request.method === 'DELETE';
	const refusal = await spend(request, dependencies.limiter, isStop ? STOP_COST : SAVE_COST);
	if (refusal !== null) return refusal;
	try {
		if (!isStop) return await save(id, request, dependencies.links);
		await stopLink(id, dependencies.links);
		return { status: 204 };
	} catch {
		return { status: 503, problem: 'unavailable', retryAfterSeconds: STORE_RETRY_SECONDS };
	}
}

async function save(id: string, request: Request, links: LinkBucket): Promise<WriteAnswer> {
	// Asked for up front, so a body too long is refused before it is read.
	const length = request.headers.get('content-length');
	if (length === null) return { status: 411, problem: 'lengthRequired' };
	if (Number(length) > MAXIMUM_DOCUMENT_BYTES) return { status: 413, problem: 'tooLarge' };
	const read = parseShareDocument(await request.text());
	if (!read.ok) return { status: 422, problem: 'unreadable' };
	const document = JSON.stringify(read.document);
	// Written again, a number can take a character more than it came with.
	if (new TextEncoder().encode(document).byteLength > MAXIMUM_DOCUMENT_BYTES) {
		return { status: 413, problem: 'tooLarge' };
	}
	return SAVED[await saveLink(id, document, links)];
}
