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
import { loadTrailGraph } from './trail-graph-loader.ts';
import { encodedSquare, goldenSquares, wayThrough } from './trail-graph-square.fixtures.ts';

/** The regions over the Thumsee and east of it, and a way that runs through both. */
const THUMSEE = { zoom: 12, x: 2194, y: 1428 };
const EAST = { zoom: 12, x: 2195, y: 1428 };
const BORDER = regionBounds(EAST).west;
const ACROSS = wayThrough(900, 'path', { sacScale: 'hiking' }, [
	[1, 47.72, BORDER - 0.01],
	[2, 47.72, BORDER + 0.01]
]);
const WEST_ONLY = wayThrough(800, 'path', {}, [
	[3, 47.72, BORDER - 0.03],
	[4, 47.721, BORDER - 0.03]
]);
const EAST_ONLY = wayThrough(1000, 'track', {}, [
	[5, 47.72, BORDER + 0.03],
	[6, 47.721, BORDER + 0.03]
]);
const WEST_POINT = { latitude: 47.72, longitude: BORDER - 0.02 };
const EAST_POINT = { latitude: 47.72, longitude: BORDER + 0.02 };

function holding(squares: Readonly<Record<string, HeldSquare>>): InMemorySquareSource {
	return new InMemorySquareSource(squares);
}

const TWO_REGIONS = {
	[squareKey('routing', THUMSEE)]: encodedSquare({
		coordinateScale: 1_000_000,
		ways: [ACROSS, WEST_ONLY]
	}),
	[squareKey('routing', EAST)]: encodedSquare({
		coordinateScale: 1_000_000,
		ways: [ACROSS, EAST_ONLY]
	})
};

/** A source that remembers what it was asked for, and answers from `inner`. */
class RecordingSource implements SquareSource {
	readonly asked: string[] = [];
	readonly #inner: SquareSource;

	constructor(inner: SquareSource) {
		this.#inner = inner;
	}

	square(set: SquareSet, tile: SquareTile, signal?: AbortSignal): Promise<SquareOutcome> {
		this.asked.push(squareKey(set, tile));
		return this.#inner.square(set, tile, signal);
	}

	squares(
		set: SquareSet,
		tiles: readonly SquareTile[],
		signal?: AbortSignal
	): Promise<SquareOutcome[]> {
		this.asked.push(...tiles.map((tile) => squareKey(set, tile)));
		return this.#inner.squares(set, tiles, signal);
	}
}

function load(coordinates: Iterable<Coordinate>, squares: SquareSource, signal?: AbortSignal) {
	return loadTrailGraph(coordinates, { squares, inflate: inflateRaw }, signal);
}

describe('loading the trail graph around a line', () => {
	it('reads the region a line lies in out of its square', async () => {
		const loaded = await load([{ latitude: 47.72, longitude: 12.85 }], holding(goldenSquares()));

		expect(loaded.status === 'loaded' && loaded.complete).toBe(true);
		expect(loaded.status === 'loaded' && loaded.graph.edges.length).toBeGreaterThan(1000);
	});

	it('merges the regions of a line at the ways they share', async () => {
		const loaded = await load([WEST_POINT, EAST_POINT], holding(TWO_REGIONS));

		expect(loaded.status === 'loaded' && loaded.graph.edges.map((edge) => edge.wayId)).toEqual([
			800, 900, 1000
		]);
		expect(loaded.status === 'loaded' && loaded.graph.nodes.map((node) => node.id)).toEqual([
			1, 2, 3, 4, 5, 6
		]);
	});

	it('asks for each region once, however often the line comes back to it', async () => {
		const source = new RecordingSource(holding(TWO_REGIONS));

		await load([WEST_POINT, EAST_POINT, WEST_POINT, EAST_POINT], source);

		expect(source.asked).toEqual([squareKey('routing', THUMSEE), squareKey('routing', EAST)]);
	});

	it('asks for no more than the first 24 regions of a long line', async () => {
		const source = new RecordingSource(holding({}));
		const line = Array.from({ length: 30 }, (_, index) => ({
			latitude: 47.72,
			longitude: 10 + index * 0.1
		}));

		await load(line, source);

		expect(source.asked).toHaveLength(24);
		expect(source.asked[0]).toBe(squareKey('routing', regionOf(line[0] ?? WEST_POINT) ?? THUMSEE));
	});

	it('says the graph is not whole when the line goes on past its first 24 regions', async () => {
		const line = Array.from({ length: 25 }, (_, index) => ({
			latitude: 47.72,
			longitude: 10 + index * 0.1
		}));

		const loaded = await load(line, holding({}));

		expect(loaded.status === 'loaded' && loaded.complete).toBe(false);
	});

	it('reads a region with no square as ground with nothing on it', async () => {
		const loaded = await load([WEST_POINT], holding({}));

		expect(loaded).toEqual({ status: 'loaded', graph: { nodes: [], edges: [] }, complete: true });
	});

	it('goes on with the regions it could read, and says the graph is not whole', async () => {
		const squares = { ...TWO_REGIONS, [squareKey('routing', EAST)]: 'unavailable' as const };

		const loaded = await load([WEST_POINT, EAST_POINT], holding(squares));

		expect(loaded.status === 'loaded' && loaded.complete).toBe(false);
		expect(loaded.status === 'loaded' && loaded.graph.edges.map((edge) => edge.wayId)).toEqual([
			800, 900
		]);
	});

	it('takes a square it cannot read as a region missing', async () => {
		const squares = { ...TWO_REGIONS, [squareKey('routing', EAST)]: Uint8Array.of(1, 2, 3, 4, 5) };

		const loaded = await load([WEST_POINT, EAST_POINT], holding(squares));

		expect(loaded.status === 'loaded' && loaded.complete).toBe(false);
	});

	it('is unavailable when no region could be read', async () => {
		const squares = {
			[squareKey('routing', THUMSEE)]: 'unavailable' as const,
			[squareKey('routing', EAST)]: encodedSquare({ coordinateScale: 1_000_000, ways: [] })
		};

		expect(await load([WEST_POINT], holding(squares))).toEqual({ status: 'unavailable' });
	});

	it('is unavailable when given up on, whatever had arrived', async () => {
		const controller = new AbortController();
		const source: SquareSource = {
			square: (set, tile) => holding(TWO_REGIONS).square(set, tile),
			squares: (set, tiles) => {
				controller.abort();
				return holding(TWO_REGIONS).squares(set, tiles);
			}
		};

		expect(await load([WEST_POINT], source, controller.signal)).toEqual({ status: 'unavailable' });
	});

	it('reads nothing for a line off the slippy map, and finds nothing there', async () => {
		const source = new RecordingSource(holding({}));

		expect(await load([{ latitude: 89, longitude: 0 }], source)).toEqual({
			status: 'loaded',
			graph: { nodes: [], edges: [] },
			complete: true
		});
		expect(source.asked).toEqual([]);
	});
});
