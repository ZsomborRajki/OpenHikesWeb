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
import { regionBounds, regionOf } from './trail-graph-grid.ts';
import { encodedSquare, wayThrough } from './trail-graph-square.fixtures.ts';
import { graphOf, TrailRegionLibrary } from './trail-region-library.ts';

/** A point in region 12/`x`/1428, a little inside its west edge. */
function inRegion(x: number): Coordinate {
	return { latitude: 47.72, longitude: regionBounds({ zoom: 12, x, y: 1428 }).west + 0.01 };
}

/** A square of one short path at `point`, its ids from `id`. */
function squareAt(point: Coordinate, id: number): Uint8Array {
	return encodedSquare({
		coordinateScale: 1_000_000,
		ways: [
			wayThrough(id, 'path', {}, [
				[id, point.latitude, point.longitude],
				[id + 1, point.latitude + 0.001, point.longitude]
			])
		]
	});
}

function keyOf(point: Coordinate): string {
	const region = regionOf(point);
	if (region === null) throw new Error('A suite’s point is on the map.');
	return squareKey('routing', region);
}

class CountingSquares implements SquareSource {
	readonly asked: string[] = [];
	readonly held: Record<string, HeldSquare> = {};

	square(set: SquareSet, tile: SquareTile, signal?: AbortSignal): Promise<SquareOutcome> {
		this.asked.push(squareKey(set, tile));
		return new InMemorySquareSource(this.held).square(set, tile, signal);
	}

	readonly squares: SquareSource['squares'] = (set, tiles, signal) =>
		Promise.all(tiles.map((tile) => this.square(set, tile, signal)));
}

function library(squares: SquareSource, now: () => number = () => 0): TrailRegionLibrary {
	return new TrailRegionLibrary({ squares, inflate: inflateRaw, now });
}

describe('the trail region library', () => {
	it('reads each region of a corridor once, and merges what it holds under it', async () => {
		const squares = new CountingSquares();
		const [west, east] = [inRegion(2194), inRegion(2195)];
		squares.held[keyOf(west)] = squareAt(west, 10);
		squares.held[keyOf(east)] = squareAt(east, 20);
		const regions = library(squares);

		const assembled = await regions.assemble([west, east, west]);
		await regions.assemble([east]);

		expect(squares.asked).toEqual([keyOf(west), keyOf(east)]);
		expect(assembled?.isMissingRegion).toBe(false);
		expect(graphOf(assembled?.graphs ?? []).edges.map((edge) => edge.wayId)).toEqual([10, 20]);
	});

	it('says a region is missing, and leaves its ground out', async () => {
		const squares = new CountingSquares();
		const [west, east] = [inRegion(2194), inRegion(2195)];
		squares.held[keyOf(west)] = squareAt(west, 10);
		squares.held[keyOf(east)] = 'unavailable';

		const assembled = await library(squares).assemble([west, east]);

		expect(assembled?.isMissingRegion).toBe(true);
		expect(assembled?.graphs).toHaveLength(1);
	});

	it('holds the 64 regions used last, and reads the one used longest ago again', async () => {
		const squares = new CountingSquares();
		const points = Array.from({ length: 65 }, (_, index) => inRegion(2100 + index));
		points.forEach((point, index) => (squares.held[keyOf(point)] = squareAt(point, index * 10)));
		const regions = library(squares);

		for (const point of points) await regions.assemble([point]);
		await regions.assemble([points[64] ?? inRegion(0)]);
		await regions.assemble([points[1] ?? inRegion(0)]);
		await regions.assemble([points[0] ?? inRegion(0)]);

		expect(squares.asked).toHaveLength(66);
		expect(squares.asked.at(-1)).toBe(keyOf(points[0] ?? inRegion(0)));
	});

	it('gives a region read again a new key, so a graph built over the old one is not reused', async () => {
		let now = 0;
		const squares = new CountingSquares();
		const point = inRegion(2194);
		squares.held[keyOf(point)] = 'unavailable';
		const regions = library(squares, () => now);

		const failed = await regions.assemble([point]);
		squares.held[keyOf(point)] = squareAt(point, 10);
		now = 60_000;
		const first = await regions.assemble([point]);
		const again = await regions.assemble([point]);

		expect(failed?.key).toBe('');
		expect(first?.key).not.toBe('');
		expect(again?.key).toBe(first?.key);
	});

	it('holds what it has of the regions under some points, and leaves out the rest', async () => {
		const squares = new CountingSquares();
		const [west, east] = [inRegion(2194), inRegion(2195)];
		squares.held[keyOf(west)] = squareAt(west, 10);
		const regions = library(squares);
		await regions.assemble([west]);

		expect(regions.held([west, east]).graphs).toEqual(regions.held([west]).graphs);
		expect(regions.held([east]).graphs).toEqual([]);
	});

	it('asks again at once for a square that failed, once its failures are forgotten', async () => {
		const squares = new CountingSquares();
		const point = inRegion(2194);
		squares.held[keyOf(point)] = 'unavailable';
		const regions = library(squares, () => 0);

		const failed = await regions.assemble([point]);
		squares.held[keyOf(point)] = squareAt(point, 10);
		const resting = await regions.assemble([point]);
		regions.forgetFailures();
		const again = await regions.assemble([point]);

		expect(failed?.isMissingRegion).toBe(true);
		expect(resting?.isMissingRegion).toBe(true);
		expect(again).toMatchObject({ isMissingRegion: false, graphs: [expect.anything()] });
	});

	it('answers nothing for a corridor given up on, and holds nothing it did not finish', async () => {
		const squares = new CountingSquares();
		const point = inRegion(2194);
		squares.held[keyOf(point)] = squareAt(point, 10);
		const regions = library(squares);
		const controller = new AbortController();
		controller.abort();

		expect(await regions.assemble([point], controller.signal)).toBeNull();
		expect(regions.held([point]).graphs).toEqual([]);
	});

	it('reads ground the server has no square for as ground with nothing on it', async () => {
		const assembled = await library(new CountingSquares()).assemble([inRegion(2194)]);

		expect(assembled?.isMissingRegion).toBe(false);
		expect(graphOf(assembled?.graphs ?? [])).toEqual({ nodes: [], edges: [] });
	});

	it('reads a square that is no square as a region it could not read', async () => {
		const squares = new CountingSquares();
		const point = inRegion(2194);
		squares.held[keyOf(point)] = Uint8Array.from([1, 2, 3]);

		expect((await library(squares).assemble([point]))?.isMissingRegion).toBe(true);
	});
});
