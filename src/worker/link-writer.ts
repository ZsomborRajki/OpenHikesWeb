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
import { linkIdOf, linkKeyOf, type Digest } from './link-key.ts';
import {
	saveLink,
	stopLink,
	STORE_RETRY_SECONDS,
	type LinkBucket,
	type SaveOutcome
} from './link-store.ts';

/** Cloudflare's rate limiter, or a suite's stand-in. */
export interface RateLimiter {
	limit(options: { key: string; delta: number }): Promise<{ success: boolean }>;
}

export interface WriterDependencies {
	readonly links: LinkBucket;
	readonly limiter: RateLimiter;
	readonly digest: Digest;
}

/** What a write came to: a status, why it was refused, and when to try again. */
export interface WriteAnswer {
	readonly status: number;
	readonly problem?: string;
	readonly retryAfterSeconds?: number;
}

/**
 * What each write takes of the limit in `wrangler.jsonc`, which is 60 a
 * minute: ten hikes shared, or sixty stopped. A stop costs little and is what
 * a hiker must always be able to do, and deleting many hikes at once stops
 * all their links.
 */
const SAVE_COST = 6;
const STOP_COST = 1;
const LIMIT_SECONDS = 60;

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
	const { success } = await dependencies.limiter.limit({
		key: networkOf(request.headers.get('cf-connecting-ip') ?? ''),
		delta: isStop ? STOP_COST : SAVE_COST
	});
	if (!success) return { status: 429, problem: 'tooMany', retryAfterSeconds: LIMIT_SECONDS };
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

/**
 * The network an address counts against: an IPv4 address itself, and the
 * first half of an IPv6 one, since the rest is the subscriber's to choose.
 */
function networkOf(address: string): string {
	if (!address.includes(':')) return address;
	const [front = '', back] = address.split('::');
	const head = front === '' ? [] : front.split(':');
	const tail = back === undefined || back === '' ? [] : back.split(':');
	const zeros = new Array<string>(Math.max(0, 8 - head.length - tail.length)).fill('0');
	return [...head, ...zeros, ...tail].slice(0, 4).join(':');
}
