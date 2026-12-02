//
// Where the viewer gets a shared hike: a port, because the page asks the
// site's own Worker and the suites ask a stand-in.
//

import type { SharedHike } from './share-document.ts';

/**
 * Why a hike could not be shown, which decides what the screen says:
 * - `notFound`: no hike has this link, or no longer has it.
 * - `unreadable`: there is one, in a form this page cannot read.
 * - `unavailable`: it could not be asked for just now; trying again may work.
 */
export type LoadProblem = 'notFound' | 'unreadable' | 'unavailable';

export type LoadOutcome =
	| { readonly ok: true; readonly hike: SharedHike }
	| { readonly ok: false; readonly problem: LoadProblem };

export interface SharedHikeSource {
	/** The hike behind link `id`. Never rejects: every failure is an outcome. */
	load(id: string): Promise<LoadOutcome>;
}
