//
// The trail graph around a line, read from the routing archive's squares as
// the iOS app assembles it (OverpassTrailGraphProvider.swift:91-133): the
// regions the line's points fall in, the first 24 of them, each read out of
// its square of one build of the archive and merged at the nodes they share.
//
// The app goes on with the regions it could read when some could not. So
// does this, and says so: a graph that is not `complete` lacks ground whose
// trails a breakdown would count as no trail, and a reader that wants the
// whole answer or none can tell. So does a line that goes on past its first
// 24 regions. The web has nothing to fall back on where the app asks
// Overpass.
//

import type { Coordinate } from '#lib/general/geodesy.ts';
import type { Inflate } from '#lib/tiles/packed-bytes.ts';
import type { SquareOutcome, SquareSource } from '#lib/tiles/square-source.ts';
import { regionBounds, regionsCovering, type TrailGraphRegion } from './trail-graph-grid.ts';
import { readTrailGraphSquare } from './trail-graph-square-file.ts';
import { EMPTY_TRAIL_GRAPH, mergedGraph, regionGraph, type TrailGraph } from './trail-graph.ts';

/**
 * What came of reading the graph around a line:
 * - `loaded`: the graph of every region that could be read. It is
 *   `complete` when each was, either from its square or as ground with
 *   nothing on it, and the line reaches no region past them.
 * - `unavailable`: no region could be read, or the reader gave up.
 */
export type TrailGraphLoad =
	| { readonly status: 'loaded'; readonly graph: TrailGraph; readonly complete: boolean }
	| { readonly status: 'unavailable' };

/** Where the squares come from, and how a packed one is unpacked. */
export interface TrailGraphSquares {
	readonly squares: SquareSource;
	readonly inflate: Inflate;
}

/**
 * The trail graph around `coordinates`. Never rejects: a square that cannot
 * be read is a region missing, and a load given up on through `signal` is
 * `unavailable`, whatever had arrived.
 */
export async function loadTrailGraph(
	coordinates: Iterable<Coordinate>,
	{ squares, inflate }: TrailGraphSquares,
	signal?: AbortSignal
): Promise<TrailGraphLoad> {
	const { regions, isTruncated } = regionsCovering(coordinates);
	const outcomes = await squares.squares('routing', regions, signal);
	const graphs = await Promise.all(
		regions.map((region, index) => regionGraphOf(region, outcomes[index], inflate))
	);
	if (signal?.aborted === true) return { status: 'unavailable' };
	const read = graphs.filter((graph) => graph !== null);
	if (regions.length > 0 && read.length === 0) return { status: 'unavailable' };
	return {
		status: 'loaded',
		graph: read.length === 0 ? EMPTY_TRAIL_GRAPH : mergedGraph(read),
		complete: !isTruncated && read.length === regions.length
	};
}

/** The graph of one region, or `null` when its square could not be read. */
async function regionGraphOf(
	region: TrailGraphRegion,
	outcome: SquareOutcome | undefined,
	inflate: Inflate
): Promise<TrailGraph | null> {
	if (outcome?.status === 'absent') return EMPTY_TRAIL_GRAPH;
	if (outcome?.status !== 'found') return null;
	const read = await readTrailGraphSquare(outcome.file, inflate);
	return read.ok ? regionGraph(read.square, regionBounds(region)) : null;
}
