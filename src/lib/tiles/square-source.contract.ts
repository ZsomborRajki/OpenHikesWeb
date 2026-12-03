//
// What every `SquareSource` does, whatever it reads from. Each adapter's own
// suite runs this against itself.
//

import { describe, expect, it } from 'vitest';
import type { HeldSquare } from './adapters/in-memory-square-source.ts';
import type { SquareSource } from './square-source.ts';

/** A source holding `squares`, by `squareKey`. */
export type SquareSourceMaker = (squares: Readonly<Record<string, HeldSquare>>) => SquareSource;

/** The tile over the Königssee, and the two below it. */
const KOENIGSSEE = { zoom: 12, x: 2195, y: 1428 };
const BELOW = { zoom: 12, x: 2195, y: 1429 };
const FURTHER = { zoom: 12, x: 2195, y: 1430 };
const FILE = Uint8Array.of(0x4f, 0x48, 0x47, 0x53, 1, 0, 1, 7);
const OTHER_FILE = Uint8Array.of(0x4f, 0x48, 0x47, 0x53, 1, 0, 1, 8);

export function describeSquareSource(name: string, make: SquareSourceMaker): void {
	describe(`${name}, as a square source`, () => {
		const source = (): SquareSource =>
			make({
				'routing/12/2195/1428': FILE,
				'routing/12/2195/1429': OTHER_FILE,
				'routing/12/2195/1430': 'unavailable',
				'routing/12/2196/1428': new Uint8Array()
			});

		it('gives a square it holds as its file', async () => {
			expect(await source().square('routing', KOENIGSSEE)).toEqual({ status: 'found', file: FILE });
		});

		it('tells two squares apart', async () => {
			expect(await source().square('routing', BELOW)).toEqual({
				status: 'found',
				file: OTHER_FILE
			});
		});

		it('finds ground with nothing on it where it holds no square', async () => {
			expect(await source().square('routing', { zoom: 12, x: 0, y: 0 })).toEqual({
				status: 'absent'
			});
		});

		it('reads an empty file as ground with nothing on it', async () => {
			expect(await source().square('routing', { zoom: 12, x: 2196, y: 1428 })).toEqual({
				status: 'absent'
			});
		});

		it('says so when a square cannot be read', async () => {
			expect(await source().square('routing', FURTHER)).toEqual({ status: 'unavailable' });
		});

		it('gives several squares at once, each in the order asked', async () => {
			expect(
				await source().squares('routing', [BELOW, { zoom: 12, x: 0, y: 0 }, FURTHER, KOENIGSSEE])
			).toEqual([
				{ status: 'found', file: OTHER_FILE },
				{ status: 'absent' },
				{ status: 'unavailable' },
				{ status: 'found', file: FILE }
			]);
		});

		it('gives none of several squares to a reader that has already given up', async () => {
			expect(await source().squares('routing', [KOENIGSSEE, BELOW], AbortSignal.abort())).toEqual([
				{ status: 'unavailable' },
				{ status: 'unavailable' }
			]);
		});

		it('gives no square to a reader that has already given up', async () => {
			expect(await source().square('routing', KOENIGSSEE, AbortSignal.abort())).toEqual({
				status: 'unavailable'
			});
		});
	});
}
