// A visit to a link always waits for the server. Keeping an earlier
// answer on a failed check would reopen a withdrawn hike offline.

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
	/** The ask out for that link, which opening it again joins. */
	#asking: Promise<void> | null = null;

	constructor(source: SharedHikeSource) {
		this.#source = source;
	}

	get state(): ViewerState {
		return this.#state;
	}

	leave() {
		this.#opens++;
		this.#id = null;
		this.#asking = null;
		this.#state = LOADING;
	}

	async open(id: string): Promise<void> {
		if (id === this.#id && this.#asking !== null) {
			await this.#asking;
			return;
		}
		const open = ++this.#opens;
		this.#id = id;
		this.#state = LOADING;
		const asking = this.#source.load(id).then((outcome) => {
			if (open !== this.#opens) return;
			this.#asking = null;
			this.#state = outcome.ok
				? { status: 'shown', hike: outcome.hike }
				: { status: 'failed', problem: outcome.problem };
		});
		this.#asking = asking;
		await asking;
	}
}
