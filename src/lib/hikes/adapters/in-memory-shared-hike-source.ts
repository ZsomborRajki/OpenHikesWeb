import { isLinkId, parseShareDocument } from '../share-document.ts';
import type { LoadOutcome, SharedHikeSource } from '../shared-hike-source.ts';

/**
 * Shared hikes held as document texts, by link id: the stand-in the suites
 * give a screen or a model. It reads each document as the page's own source
 * does, so a suite cannot show a hike the page would refuse.
 */
export class InMemorySharedHikeSource implements SharedHikeSource {
	readonly #documents: ReadonlyMap<string, string>;

	constructor(documents: Readonly<Record<string, string>> = {}) {
		this.#documents = new Map(Object.entries(documents));
	}

	load(id: string): Promise<LoadOutcome> {
		const text = isLinkId(id) ? this.#documents.get(id) : undefined;
		if (text === undefined) return Promise.resolve({ ok: false, problem: 'notFound' });
		const read = parseShareDocument(text);
		return Promise.resolve(
			read.ok ? { ok: true, hike: read.hike } : { ok: false, problem: 'unreadable' }
		);
	}
}
