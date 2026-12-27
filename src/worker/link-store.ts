//
// The hikes shared from a phone with no iCloud account, which is to say from
// Android: one object a link in an R2 bucket, named by the link id and
// holding the document alone. Nothing says who shared it or from where.
//
// A stopped link leaves an empty object behind. A phone that gave up waiting
// on a save and stopped the link instead would otherwise see the save land
// after the stop, and bring back a hike its sender took down. A save only
// ever fills a name with nothing under it, which R2 decides as it commits, so
// a stop is final whichever of the two arrives first.
//

import type { Lookup } from './cloudkit-lookup.ts';

/** An object as the store reads it. */
interface StoredObject {
	readonly size: number;
	text(): Promise<string>;
}

/** The part of an R2 bucket the store uses: Cloudflare's, or a suite's stand-in. */
export interface LinkBucket {
	get(key: string): Promise<StoredObject | null>;
	/** Answers `null` when `onlyIf` kept the object from being written. */
	put(key: string, value: string, options?: { onlyIf: Headers }): Promise<unknown>;
}

/**
 * What became of a save: written now, there already as the same document,
 * refused because the link was stopped, or refused because it holds another
 * document. A link is never edited in place.
 */
export type SaveOutcome = 'created' | 'unchanged' | 'stopped' | 'taken';

/** How long to ask a caller to wait when the bucket does not answer. */
export const STORE_RETRY_SECONDS = 30;

/** What the bucket holds under `id`, in the words CloudKit's lookup uses. */
export async function lookUpStoredLink(id: string, bucket: LinkBucket): Promise<Lookup> {
	try {
		const object = await bucket.get(id);
		if (object === null || object.size === 0) return { found: false, problem: 'notFound' };
		return { found: true, text: await object.text() };
	} catch {
		return { found: false, problem: 'unavailable', retryAfterSeconds: STORE_RETRY_SECONDS };
	}
}

export async function saveLink(
	id: string,
	document: string,
	bucket: LinkBucket
): Promise<SaveOutcome> {
	const onlyIf = new Headers({ 'if-none-match': '*' });
	if ((await bucket.put(id, document, { onlyIf })) !== null) return 'created';
	const existing = await bucket.get(id);
	if (existing === null || existing.size === 0) return 'stopped';
	return (await existing.text()) === document ? 'unchanged' : 'taken';
}

/** Empties the link, whether or not its save has landed yet. */
export async function stopLink(id: string, bucket: LinkBucket): Promise<void> {
	await bucket.put(id, '');
}
