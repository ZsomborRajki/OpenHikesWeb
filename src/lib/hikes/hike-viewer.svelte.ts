//
// The shared hike on show: asked for when a link is opened, and what the
// screen draws while it waits and once it has an answer.
//
// A link opened again while its hike is on show, or on its way, is not
// asked for again: going from a hike to its editor and back shows the hike
// the page has. A link that failed is asked for again, which is Try Again.
//

import type { LoadProblem, SharedHikeSource } from './shared-hike-source.ts';
import type { SharedHike } from './share-document.ts';

export type ViewerState =
	| { readonly status: 'loading' }
	| { readonly status: 'shown'; readonly hike: SharedHike }
	| { readonly status: 'failed'; readonly problem: LoadProblem };

const LOADING: ViewerState = { status: 'loading' };

export class HikeViewer {
	readonly #source: SharedHikeSource;
	#state = $state.raw<ViewerState>(LOADING);
	/** Counts the opens, so an answer that arrives after a newer open is dropped. */
	#opens = 0;
	/** The link on show, or on its way. */
	#id: string | null = null;

	constructor(source: SharedHikeSource) {
		this.#source = source;
	}

	get state(): ViewerState {
		return this.#state;
	}

	/** Shows the hike behind link `id`, once it has been asked for: see the file header. */
	async open(id: string): Promise<void> {
		if (id === this.#id && this.#state.status !== 'failed') return;
		const open = ++this.#opens;
		this.#id = id;
		this.#state = LOADING;
		const outcome = await this.#source.load(id);
		if (open !== this.#opens) return;
		this.#state = outcome.ok
			? { status: 'shown', hike: outcome.hike }
			: { status: 'failed', problem: outcome.problem };
	}
}
