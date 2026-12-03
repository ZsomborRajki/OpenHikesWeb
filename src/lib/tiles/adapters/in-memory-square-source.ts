import type { SquareOutcome, SquareSource } from '../square-source.ts';
import type { SquareSet, SquareTile } from '../tile-manifest.ts';

/** A square a stand-in holds: its file, or `'unavailable'` for one it cannot give. */
export type HeldSquare = Uint8Array | 'unavailable';

/** What a stand-in holds a square under: `routing/12/2195/1428`. */
export function squareKey(set: SquareSet, { zoom, x, y }: SquareTile): string {
	return `${set}/${String(zoom)}/${String(x)}/${String(y)}`;
}

/**
 * Squares held in memory, by `squareKey`: the stand-in the suites give
 * whatever reads squares. As on the server, a square it does not hold is
 * ground with nothing on it, and so is an empty file.
 */
export class InMemorySquareSource implements SquareSource {
	readonly #squares: ReadonlyMap<string, HeldSquare>;

	constructor(squares: Readonly<Record<string, HeldSquare>> = {}) {
		this.#squares = new Map(Object.entries(squares));
	}

	square(set: SquareSet, tile: SquareTile, signal?: AbortSignal): Promise<SquareOutcome> {
		const held = this.#squares.get(squareKey(set, tile));
		if (signal?.aborted === true || held === 'unavailable') {
			return Promise.resolve({ status: 'unavailable' });
		}
		return Promise.resolve(
			held === undefined || held.length === 0
				? { status: 'absent' }
				: { status: 'found', file: held }
		);
	}

	/** One build: it holds no other. */
	squares(
		set: SquareSet,
		tiles: readonly SquareTile[],
		signal?: AbortSignal
	): Promise<SquareOutcome[]> {
		return Promise.all(tiles.map((tile) => this.square(set, tile, signal)));
	}
}
