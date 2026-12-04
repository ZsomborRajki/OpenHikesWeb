//
// The shared hike on show: asked for when a link is opened, and what the
// screen draws while it waits and once it has an answer.
//
// A link opened again while it is on its way joins the ask already out.
// A link opened again while its hike is on show is asked for again, and the
// hike stays on show meanwhile: going from a hike to its editor and back
// waits on nothing, and a link stopped since is gone on the next visit, as
// soon as the Worker's five minutes let it be. The answer replaces the hike
// only when it says the link no longer opens one. A link is never edited in
// place, so a hike it gives is the one on show, which stays the same object
// for whatever was opened from it; and an ask that could not be made says
// nothing about the link either way.
//

import { untrack } from 'svelte';
import type { LoadOutcome, LoadProblem, SharedHikeSource } from './shared-hike-source.ts';
import type { SharedHike } from './share-document.ts';

export type ViewerState =
	| { readonly status: 'loading' }
	| { readonly status: 'shown'; readonly hike: SharedHike }
	| { readonly status: 'failed'; readonly problem: LoadProblem };

type Shown = Extract<ViewerState, { status: 'shown' }>;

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

	/**
	 * Shows the hike behind link `id`, once it has been asked for: see the
	 * file header. An effect that opens a link does not run again on its
	 * answer, because the state on show is read here untracked.
	 */
	async open(id: string): Promise<void> {
		if (id === this.#id && this.#asking !== null) {
			await this.#asking;
			return;
		}
		const open = ++this.#opens;
		const state = untrack(() => this.#state);
		const kept = id === this.#id && state.status === 'shown' ? state : null;
		this.#id = id;
		if (kept === null) this.#state = LOADING;
		const asking = this.#source.load(id).then((outcome) => {
			if (open !== this.#opens) return;
			this.#asking = null;
			this.#state = answered(outcome, kept);
		});
		this.#asking = asking;
		await asking;
	}
}

/** What an answer leaves on show, where `kept` is the hike that was on show for the same link. */
function answered(outcome: LoadOutcome, kept: Shown | null): ViewerState {
	if (kept !== null && (outcome.ok || outcome.problem === 'unavailable')) return kept;
	return outcome.ok
		? { status: 'shown', hike: outcome.hike }
		: { status: 'failed', problem: outcome.problem };
}
