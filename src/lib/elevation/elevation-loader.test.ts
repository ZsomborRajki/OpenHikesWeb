import { describe, expect, it } from 'vitest';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import {
	InMemorySquareSource,
	squareKey,
	type HeldSquare
} from '#lib/tiles/adapters/in-memory-square-source.ts';
import type { SquareOutcome, SquareSource } from '#lib/tiles/square-source.ts';
import type { SquareSet, SquareTile } from '#lib/tiles/tile-manifest.ts';
import { readHeights } from './elevation-loader.ts';
import { UNKNOWN_HEIGHT } from './elevation-square-file.ts';
import {
	encodedElevationSquare,
	goldenHeightReader,
	PINNED_POINTS,
	squareOfHeights
} from './elevation-square.fixtures.ts';
import { squareTile, type ElevationSquare } from './elevation-square-grid.ts';

/** The square north of the Königssee, and the one east of it. */
const HERE: ElevationSquare = { row: 338, column: 1543 };
const EAST: ElevationSquare = { row: 338, column: 1544 };
/** Its north-west post, and a post's step each way. */
const NORTH = 90 - 338 / 8;
const WEST = 1543 / 8 - 180;
const STEP = 1 / 3600;

function keyOf(square: ElevationSquare): string {
	return squareKey('elevation', squareTile(square));
}

/** A square whose post at row r and column c is 1000 + r + 2c meters high. */
function slope(square: ElevationSquare, unknown?: readonly [number, number]): Uint8Array {
	return encodedElevationSquare(
		squareOfHeights(square, (row, column) =>
			unknown?.[0] === row && unknown[1] === column ? UNKNOWN_HEIGHT : 1000 + row + 2 * column
		)
	);
}

class CountingSquares implements SquareSource {
	readonly asked: string[] = [];
	readonly #held: InMemorySquareSource;

	constructor(held: Readonly<Record<string, HeldSquare>>) {
		this.#held = new InMemorySquareSource(held);
	}

	square(set: SquareSet, tile: SquareTile, signal?: AbortSignal): Promise<SquareOutcome> {
		this.asked.push(squareKey(set, tile));
		return this.#held.square(set, tile, signal);
	}

	readonly squares: SquareSource['squares'] = (set, tiles, signal) =>
		Promise.all(tiles.map((tile) => this.square(set, tile, signal)));
}

function heightsFrom(held: Readonly<Record<string, HeldSquare>>, points: readonly Coordinate[]) {
	const squares = new CountingSquares(held);
	return { squares, answer: readHeights(points, { squares, inflate: inflateRaw }) };
}

describe('reading heights', () => {
	// The tile server's square, as an independent reading of the app's grid
	// reads it: the same heights, to the last digit, at these and 2,000 more.
	it('reads the server’s heights north of the Königssee as the app reads them', async () => {
		const answer = await goldenHeightReader()(PINNED_POINTS);

		expect(answer.status).toBe('read');
		const heights = answer.status === 'read' ? answer.heights : [];
		expect(heights[0]).toBe(652);
		expect(heights[1]).toBeCloseTo(653.04, 9);
		expect(heights[2]).toBe(769);
	});

	it('reads each point off the plane through the four posts around it, in the order asked', async () => {
		const { answer } = heightsFrom({ [keyOf(HERE)]: slope(HERE) }, [
			{ latitude: NORTH - 10.5 * STEP, longitude: WEST + 20.25 * STEP },
			{ latitude: NORTH, longitude: WEST }
		]);

		expect(await answer).toEqual({ status: 'read', heights: [1000 + 10.5 + 40.5, 1000] });
	});

	it('reads both squares for a point between two', async () => {
		const { squares, answer } = heightsFrom(
			{ [keyOf(HERE)]: slope(HERE), [keyOf(EAST)]: slope(EAST) },
			[{ latitude: NORTH - 10 * STEP, longitude: WEST + 449.5 * STEP }]
		);

		// Half way from the last column of one (1000 + 10 + 898) to the first of the next (1010).
		expect(await answer).toEqual({ status: 'read', heights: [(1908 + 1010) / 2] });
		expect(squares.asked).toEqual([keyOf(HERE), keyOf(EAST)]);
	});

	it('reads sea, which has no square, at sea level', async () => {
		const { answer } = heightsFrom({}, [{ latitude: 54.5, longitude: 3 }]);

		expect(await answer).toEqual({ status: 'read', heights: [0] });
	});

	it('gives no height beside a post with none', async () => {
		const { answer } = heightsFrom({ [keyOf(HERE)]: slope(HERE, [10, 20]) }, [
			{ latitude: NORTH - 10.5 * STEP, longitude: WEST + 20.5 * STEP },
			{ latitude: NORTH - 100 * STEP, longitude: WEST + 100 * STEP }
		]);
		const heights = await answer;

		expect(heights.status === 'read' && Number.isNaN(heights.heights[0])).toBe(true);
		expect(heights.status === 'read' && heights.heights[1]).toBe(1300);
	});

	it('gives no height at a point that is no place', async () => {
		const { squares, answer } = heightsFrom({}, [{ latitude: 91, longitude: 0 }]);
		const heights = await answer;

		expect(heights.status === 'read' && Number.isNaN(heights.heights[0])).toBe(true);
		expect(squares.asked).toEqual([]);
	});

	it('answers nothing for any point when one square would not come', async () => {
		const { answer } = heightsFrom({ [keyOf(HERE)]: slope(HERE), [keyOf(EAST)]: 'unavailable' }, [
			{ latitude: NORTH - STEP, longitude: WEST + STEP },
			{ latitude: NORTH - STEP, longitude: WEST + 460 * STEP }
		]);

		expect(await answer).toEqual({ status: 'unavailable' });
	});

	it('refuses a square of another size, which would put heights on the wrong posts', async () => {
		const wide = encodedElevationSquare(squareOfHeights({ row: 300, column: 0 }, () => 1));
		const { answer } = heightsFrom({ [keyOf(HERE)]: wide }, [
			{ latitude: NORTH - STEP, longitude: WEST + STEP }
		]);

		expect(await answer).toEqual({ status: 'unavailable' });
	});

	it('refuses a square that is no square', async () => {
		const { answer } = heightsFrom({ [keyOf(HERE)]: Uint8Array.from([1, 2, 3]) }, [
			{ latitude: NORTH - STEP, longitude: WEST + STEP }
		]);

		expect(await answer).toEqual({ status: 'unavailable' });
	});

	it('asks nothing for a line across more than 64 squares', async () => {
		const line = Array.from({ length: 70 }, (_, index) => ({
			latitude: 47.6,
			longitude: 5 + index / 8
		}));
		const { squares, answer } = heightsFrom({}, line);

		expect(await answer).toEqual({ status: 'tooLong' });
		expect(squares.asked).toEqual([]);
	});

	it('asks nothing for no points', async () => {
		const { squares, answer } = heightsFrom({}, []);

		expect(await answer).toEqual({ status: 'read', heights: [] });
		expect(squares.asked).toEqual([]);
	});

	it('answers nothing once given up on', async () => {
		const controller = new AbortController();
		controller.abort();

		const answer = await readHeights(
			[{ latitude: NORTH - STEP, longitude: WEST + STEP }],
			{ squares: new InMemorySquareSource({ [keyOf(HERE)]: slope(HERE) }), inflate: inflateRaw },
			controller.signal
		);

		expect(answer).toEqual({ status: 'unavailable' });
	});
});
