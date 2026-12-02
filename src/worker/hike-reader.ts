//
// A shared hike as the Worker serves it: looked up in CloudKit, read against
// the share document's rules, and kept at the edge for a few minutes, so a
// link that is passed around costs CloudKit one lookup per Cloudflare
// location rather than one per visit.
//
// That is also how long a link the sender has stopped sharing keeps showing:
// a stopped link is gone everywhere within `FOUND_SECONDS`.
//

import {
	parseShareDocument,
	type ShareDocument,
	type SharedHike
} from '#lib/hikes/share-document.ts';
import type { Lookup } from './cloudkit-lookup.ts';

export type HikeAnswer =
	| { readonly status: 'found'; readonly document: ShareDocument; readonly hike: SharedHike }
	| { readonly status: 'notFound' | 'unreadable' }
	| { readonly status: 'unavailable'; readonly retryAfterSeconds: number };

/** The part of the Cache API the reader uses: Cloudflare's, or a suite's stand-in. */
export interface EdgeCache {
	match(request: Request): Promise<Response | undefined>;
	put(request: Request, response: Response): Promise<void>;
}

export interface ReaderDependencies {
	readonly lookUp: (id: string) => Promise<Lookup>;
	readonly cache: EdgeCache;
	/** Lets the cache be written after the answer has gone. */
	readonly waitUntil: (promise: Promise<unknown>) => void;
}

/** How long a hike is kept at the edge, and so how long a stopped link lasts. */
const FOUND_SECONDS = 300;
/** A link with nothing behind it is kept a shorter while: it may be shared a minute later. */
const MISSING_SECONDS = 60;
/** The key of a hike in the cache: no request of a visitor's names it, so none can fill it. */
const CACHE_ORIGIN = 'https://hike-cache.openhikes.app';

export async function readHike(id: string, dependencies: ReaderDependencies): Promise<HikeAnswer> {
	const key = new Request(`${CACHE_ORIGIN}/${id}`);
	const cached = await dependencies.cache.match(key);
	if (cached !== undefined) return answerFrom(cached.status, await cached.text());

	const lookup = await dependencies.lookUp(id);
	if (!lookup.found && lookup.problem === 'unavailable') {
		return { status: 'unavailable', retryAfterSeconds: lookup.retryAfterSeconds };
	}
	const status = lookup.found ? 200 : 404;
	const text = lookup.found ? lookup.text : lookup.problem;
	const answer = answerFrom(status, text);
	const seconds = answer.status === 'found' ? FOUND_SECONDS : MISSING_SECONDS;
	dependencies.waitUntil(
		dependencies.cache.put(
			key,
			new Response(text, { status, headers: { 'cache-control': `max-age=${String(seconds)}` } })
		)
	);
	return answer;
}

/** What a stored answer says: a document to read, or why there is none. */
function answerFrom(status: number, text: string): HikeAnswer {
	if (status !== 200) return { status: text === 'unreadable' ? 'unreadable' : 'notFound' };
	const read = parseShareDocument(text);
	return read.ok
		? { status: 'found', document: read.document, hike: read.hike }
		: { status: 'unreadable' };
}
