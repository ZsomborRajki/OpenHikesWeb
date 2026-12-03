//
// Where the page gets the tile server's pre-built squares: a port, because
// the page asks the server and the suites ask a stand-in.
//

import type { SquareSet, SquareTile } from './tile-manifest.ts';

/**
 * What the server says of one square:
 * - `found`: the square's file, as it was served, envelope and all.
 * - `absent`: no tile, which is ground with nothing on it. Every archive the
 *   manifest lists is the whole world.
 * - `unavailable`: it could not be read just now: no archive this build
 *   reads, a network that failed, or an answer that means neither.
 */
export type SquareOutcome =
	| { readonly status: 'found'; readonly file: Uint8Array }
	| { readonly status: 'absent' }
	| { readonly status: 'unavailable' };

export interface SquareSource {
	/**
	 * Tile `tile` of set `set`. Never rejects: every failure is an outcome,
	 * and so is being given up on through `signal`, which is `unavailable`.
	 */
	square(set: SquareSet, tile: SquareTile, signal?: AbortSignal): Promise<SquareOutcome>;
}
