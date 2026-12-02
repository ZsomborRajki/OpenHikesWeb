//
// A shared hike from the site's own Worker, which reads it from CloudKit and
// answers at /api/hikes/<id> with the document, checked, or with a status
// that says why not. The page itself never talks to Apple.
//
// The document is read again here rather than trusted: the Worker and the
// page may come from two different deploys for a moment, and a reader that
// trusts its input is one bug away from drawing nonsense.
//

import { isLinkId, parseShareDocument } from '../share-document.ts';
import type { LoadOutcome, SharedHikeSource } from '../shared-hike-source.ts';

/** `fetch`, or a stand-in for it. */
export type Fetch = (url: string) => Promise<Response>;

const NOT_FOUND = 404;
/** What the Worker answers when CloudKit holds a record it cannot read as a document. */
const BAD_GATEWAY = 502;

export class HttpSharedHikeSource implements SharedHikeSource {
	readonly #fetch: Fetch;

	constructor(fetch: Fetch) {
		this.#fetch = fetch;
	}

	async load(id: string): Promise<LoadOutcome> {
		if (!isLinkId(id)) return { ok: false, problem: 'notFound' };
		let response: Response;
		let text: string;
		try {
			response = await this.#fetch(`/api/hikes/${id}`);
			text = await response.text();
		} catch {
			return { ok: false, problem: 'unavailable' };
		}
		if (response.status === NOT_FOUND) return { ok: false, problem: 'notFound' };
		if (response.status === BAD_GATEWAY) return { ok: false, problem: 'unreadable' };
		if (!response.ok) return { ok: false, problem: 'unavailable' };
		const read = parseShareDocument(text);
		return read.ok ? { ok: true, hike: read.hike } : { ok: false, problem: 'unreadable' };
	}
}
