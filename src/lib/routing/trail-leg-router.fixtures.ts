//
// The legs the router is pinned on: three over the region of zoom 12 that
// holds the Königssee's north shore, routed over the tile server's square
// for it, which `scripts/square-fixtures.ts` cuts to the ways they need.
//

import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import {
	InMemorySquareSource,
	type HeldSquare
} from '#lib/tiles/adapters/in-memory-square-source.ts';
import { TrailLegRouter, type TrailLegEnds } from './trail-leg-router.ts';
import { goldenSquares } from './trail-graph-square.fixtures.ts';

/** The region every leg below lies in. */
export const ROUTER_REGION = { zoom: 12, x: 2195, y: 1428 };

/**
 * Two legs between nodes of the graph, each with one way offered beside the
 * one drawn, and one whose end is more than 100 m from any way.
 */
export const ROUTER_LEGS = {
	acrossTheHill: {
		start: { latitude: 47.747419, longitude: 12.950669 },
		end: { latitude: 47.739066, longitude: 12.971089 }
	},
	alongTheValley: {
		start: { latitude: 47.735311, longitude: 12.933156 },
		end: { latitude: 47.717709, longitude: 13.004762 }
	},
	offTheMap: {
		start: { latitude: 47.73, longitude: 12.94 },
		end: { latitude: 47.715, longitude: 12.98 }
	}
} as const satisfies Readonly<Record<string, TrailLegEnds>>;

/**
 * A router over the golden squares, with each of `instead` held in place of
 * the square under its key, and the clock `now`.
 */
export function goldenRouter(
	instead: Readonly<Record<string, HeldSquare>> = {},
	now: () => number = () => 0
): TrailLegRouter {
	const squares = new InMemorySquareSource({ ...goldenSquares(), ...instead });
	return new TrailLegRouter({ squares, inflate: inflateRaw, now });
}
