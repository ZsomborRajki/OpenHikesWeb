import { describe, expect, it } from 'vitest';
import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import {
	InMemorySquareSource,
	squareKey,
	type HeldSquare
} from '#lib/tiles/adapters/in-memory-square-source.ts';
import type { SquareOutcome, SquareSource } from '#lib/tiles/square-source.ts';
import type { SquareSet, SquareTile } from '#lib/tiles/tile-manifest.ts';
import { regionOf } from './trail-graph-grid.ts';
import { encodedSquare, wayThrough } from './trail-graph-square.fixtures.ts';
import type { SquareWay } from './trail-graph-square-file.ts';
import { goldenRouter, ROUTER_LEGS, ROUTER_REGION } from './trail-leg-router.fixtures.ts';
import {
	straightRoute,
	TrailLegRouter,
	type LegRoute,
	type TrailLegEnds
} from './trail-leg-router.ts';

/** A path running north along one meridian, a node every 111 m, in region 12/2193/1428. */
const WEST = 12.8;
const LATITUDES = [47.718, 47.719, 47.72, 47.721, 47.722];
const OFF_PATH = 12.82;

function at(latitude: number, longitude: number = WEST): Coordinate {
	return { latitude, longitude };
}

const PATH = wayThrough(
	10,
	'path',
	{ name: 'Ridge Path' },
	LATITUDES.map((latitude, index) => [index + 1, latitude, WEST])
);

/** A source that holds what a suite puts in it, remembers what it was asked, and can change its mind. */
class ScriptedSquares implements SquareSource {
	readonly asked: string[] = [];
	readonly held = new Map<string, HeldSquare>();

	square(set: SquareSet, tile: SquareTile, signal?: AbortSignal): Promise<SquareOutcome> {
		const key = squareKey(set, tile);
		this.asked.push(key);
		return new InMemorySquareSource(Object.fromEntries(this.held)).square(set, tile, signal);
	}

	readonly squares: SquareSource['squares'] = (set, tiles, signal) =>
		Promise.all(tiles.map((tile) => this.square(set, tile, signal)));
}

/** A source that never answers until it is given up on, as a stalled server does. */
class StalledSquares implements SquareSource {
	readonly asked = Promise.withResolvers<undefined>();

	square(_set: SquareSet, _tile: SquareTile, signal?: AbortSignal): Promise<SquareOutcome> {
		this.asked.resolve(undefined);
		return new Promise((resolve) => {
			signal?.addEventListener('abort', () => {
				resolve({ status: 'unavailable' });
			});
		});
	}

	readonly squares: SquareSource['squares'] = (set, tiles, signal) =>
		Promise.all(tiles.map((tile) => this.square(set, tile, signal)));
}

/** A router over squares that never come, each leg's question given up on at `deadline`. */
function stalledRouter(deadline: () => AbortSignal) {
	const squares = new StalledSquares();
	return {
		squares,
		router: new TrailLegRouter({ squares, inflate: inflateRaw, now: () => 0, deadline })
	};
}

/** The key of the square holding the region `point` lies in. */
function regionKey(point: Coordinate): string {
	const region = regionOf(point);
	if (region === null) throw new Error('A suite’s point is on the map.');
	return squareKey('routing', region);
}

/** A router over one region's square of `ways`, the region the first way starts in. */
function routerOver(ways: readonly SquareWay[]): {
	router: TrailLegRouter;
	squares: ScriptedSquares;
} {
	const squares = new ScriptedSquares();
	const first = ways[0]?.nodes[0];
	const key = regionKey(
		first === undefined ? at(LATITUDES[0] ?? 0) : at(first.latitude / 1e6, first.longitude / 1e6)
	);
	squares.held.set(key, encodedSquare({ coordinateScale: 1_000_000, ways }));
	return { router: new TrailLegRouter({ squares, inflate: inflateRaw, now: () => 0 }), squares };
}

function leg(from: Coordinate, to: Coordinate): TrailLegEnds {
	return { start: from, end: to };
}

async function answer(router: TrailLegRouter, ends: TrailLegEnds): Promise<LegRoute> {
	const route = await router.route(ends);
	if (route === null) throw new Error('A leg nobody gave up on is answered.');
	return route;
}

/** A loop beside `PATH` at longitude `side`, from its first node to its last: way `id`, its own nodes from `firstNode`. */
function loopAt(side: number, id = 20, firstNode = 100): SquareWay {
	const middle = LATITUDES.slice(1, -1).map(
		(latitude, index) => [firstNode + index, latitude, side] as const
	);
	return wayThrough(id, 'path', {}, [
		[1, LATITUDES[0] ?? 0, WEST],
		...middle,
		[5, LATITUDES.at(-1) ?? 0, WEST]
	]);
}

const FROM_FIRST_TO_LAST = leg(at(LATITUDES[0] ?? 0), at(LATITUDES.at(-1) ?? 0));

describe('the leg router', () => {
	it('follows a path between two points on it, through the path’s own points', async () => {
		const { router } = routerOver([PATH]);

		const route = await answer(router, leg(at(47.718), at(47.721)));

		expect(route.snap).toEqual({ status: 'snapped' });
		expect(route.coordinates.length).toBeGreaterThan(2);
		expect(route.coordinates.every((point) => Math.abs(point.longitude - WEST) < 1e-4)).toBe(true);
		expect(route.distanceMeters).toBeCloseTo(distanceMeters(at(47.718), at(47.721)), 0);
	});

	it('starts and ends at the points put down, never at the path', async () => {
		const { router } = routerOver([PATH]);
		const start = at(47.7185, WEST + 0.0005);
		const end = at(47.7215, WEST - 0.0005);

		const route = await answer(router, leg(start, end));

		expect(route.coordinates[0]).toEqual(start);
		expect(route.coordinates.at(-1)).toEqual(end);
		expect(route.coordinates[1]).toEqual({ latitude: 47.7185, longitude: WEST });
	});

	it('follows the one edge both ends land on, with nothing offered beside it', async () => {
		const { router } = routerOver([PATH]);

		const route = await answer(router, leg(at(47.7182), at(47.7188)));

		expect(route.snap).toEqual({ status: 'snapped' });
		expect(route.coordinates).toEqual([at(47.7182), at(47.7188)]);
		expect(route.alternatives).toEqual([]);
	});

	it('leaves a leg far from any path straight, as the line drawn', async () => {
		const { router } = routerOver([PATH]);
		const ends = leg(at(47.718, OFF_PATH), at(47.721, OFF_PATH));

		const route = await answer(router, ends);

		expect(route).toEqual({
			coordinates: [ends.start, ends.end],
			distanceMeters: distanceMeters(ends.start, ends.end),
			snap: { status: 'unmapped', gap: 'noPathBetween' },
			alternatives: []
		});
	});

	it('takes a tap within 100 m of a path to mean it, and one further to mean nothing', async () => {
		const { router } = routerOver([PATH]);
		// A degree of longitude here is 74,900 m.
		const near = await answer(router, leg(at(47.718, WEST + 0.0012), at(47.721)));
		const far = await answer(router, leg(at(47.718, WEST + 0.0014), at(47.721)));

		expect(near.snap).toEqual({ status: 'snapped' });
		expect(far.snap).toEqual({ status: 'unmapped', gap: 'noPathBetween' });
	});

	it('takes a tap within 5 cm of the path as its own landing', async () => {
		const { router } = routerOver([PATH]);
		const start = at(47.7185, WEST + 0.0000004);

		const route = await answer(router, leg(start, at(47.721)));

		expect(route.coordinates[0]).toEqual(start);
		expect(route.coordinates[1]).toEqual(at(47.719));
	});

	it('follows a path that winds to eleven times the straight line: within eight times it and a kilometer', async () => {
		// Two banks 300 m apart, joined by a bridge 1.5 km upstream: 3.3 km of the 3.4 km allowed.
		const { router } = routerOver([
			wayThrough(1, 'path', {}, [
				[1, 47.7, WEST],
				[2, 47.7135, WEST]
			]),
			wayThrough(2, 'footway', {}, [
				[2, 47.7135, WEST],
				[3, 47.7135, WEST + 0.004]
			]),
			wayThrough(3, 'path', {}, [
				[3, 47.7135, WEST + 0.004],
				[4, 47.7, WEST + 0.004]
			])
		]);

		const route = await answer(router, leg(at(47.7), at(47.7, WEST + 0.004)));

		expect(route.snap).toEqual({ status: 'snapped' });
		expect(route.distanceMeters).toBeGreaterThan(3300);
		expect(route.distanceMeters).toBeLessThan(3400);
	});

	it('leaves a leg straight when one end is off every path', async () => {
		const { router } = routerOver([PATH]);

		const route = await answer(router, leg(at(47.718), at(47.721, OFF_PATH)));

		expect(route.snap).toEqual({ status: 'unmapped', gap: 'noPathBetween' });
	});

	it('leaves a leg straight when the only way between its ends costs more than its budget', async () => {
		const { router } = routerOver([
			wayThrough(1, 'path', {}, [
				[1, 47.7, WEST],
				[2, 47.79, WEST]
			]),
			wayThrough(2, 'path', {}, [
				[2, 47.79, WEST],
				[3, 47.79, WEST + 0.003]
			]),
			wayThrough(3, 'path', {}, [
				[3, 47.79, WEST + 0.003],
				[4, 47.7, WEST + 0.003]
			])
		]);

		const route = await answer(router, leg(at(47.745), at(47.745, WEST + 0.003)));

		expect(route.snap).toEqual({ status: 'unmapped', gap: 'noPathBetween' });
	});

	it('goes through the node two edges share, with nothing to offer beside so short a way', async () => {
		const { router } = routerOver([
			wayThrough(1, 'path', {}, [
				[1, 47.7, WEST],
				[2, 47.701, WEST]
			]),
			wayThrough(2, 'path', {}, [
				[2, 47.701, WEST],
				[3, 47.701, WEST + 0.0015]
			])
		]);

		const route = await answer(router, leg(at(47.7005), at(47.701, WEST + 0.00075)));

		// A tap on the path is its own landing: the two are one point, the first of them kept.
		expect(route.coordinates).toHaveLength(3);
		expect(route.coordinates[1]).toEqual(at(47.701));
		expect(route.alternatives).toEqual([]);
	});

	it('takes ground with nothing on it for an answer, and no warning', async () => {
		const { router } = routerOver([]);

		const route = await answer(router, leg(at(47.718), at(47.721)));

		expect(route.snap).toEqual({ status: 'unmapped', gap: 'noPathBetween' });
	});

	it('asks nothing about a leg of more than 20 km', async () => {
		const { router, squares } = routerOver([PATH]);

		const route = await answer(router, leg(at(47.718), at(47.918)));

		expect(route.snap).toEqual({ status: 'unmapped', gap: 'tooFarApart' });
		expect(squares.asked).toEqual([]);
	});

	it('refuses a leg a region could not be read for, straight', async () => {
		const { router, squares } = routerOver([PATH]);
		squares.held.set(regionKey(at(47.718)), 'unavailable');
		const ends = leg(at(47.718), at(47.721));

		const route = await answer(router, ends);

		expect(route.snap).toEqual({ status: 'refused' });
		expect(route.coordinates).toEqual([ends.start, ends.end]);
	});

	it('keeps no refusal, and asks a square that failed again a minute later', async () => {
		let now = 0;
		const squares = new ScriptedSquares();
		squares.held.set(regionKey(at(47.718)), 'unavailable');
		const router = new TrailLegRouter({ squares, inflate: inflateRaw, now: () => now });
		const ends = leg(at(47.718), at(47.721));

		await answer(router, ends);
		now = 59_999;
		const soon = await answer(router, ends);
		squares.held.set(regionKey(at(47.718)), encodedSquare({ coordinateScale: 1e6, ways: [PATH] }));
		now = 60_000;
		const later = await answer(router, ends);

		expect(soon.snap).toEqual({ status: 'refused' });
		expect(squares.asked).toHaveLength(2);
		expect(later.snap).toEqual({ status: 'snapped' });
	});

	it('keeps a settled answer, and asks nothing to give it again', async () => {
		const { router, squares } = routerOver([PATH]);
		const ends = leg(at(47.718), at(47.721));

		const first = await router.route(ends);
		const second = await router.route(ends);

		expect(second).toBe(first);
		expect(squares.asked).toHaveLength(1);
	});

	it('keeps the last 256 answers, the oldest going first', async () => {
		const { router, squares } = routerOver([PATH]);
		const ends = (index: number) => leg(at(47.718 + index * 1e-6), at(47.721));
		const kept: (LegRoute | null)[] = [];

		for (let index = 0; index <= 256; index += 1) kept.push(await router.route(ends(index)));

		expect(await router.route(ends(1))).toBe(kept[1]);
		expect(await router.route(ends(0))).not.toBe(kept[0]);
		expect(await router.route(ends(0))).toEqual(kept[0]);
		expect(squares.asked).toHaveLength(1);
		expect(router.indexesBuilt).toBe(1);
	});

	it('answers nothing for a leg given up on', async () => {
		const { router } = routerOver([PATH]);
		const controller = new AbortController();
		controller.abort();

		expect(await router.route(leg(at(47.718), at(47.721)), controller.signal)).toBeNull();
	});

	it('does not count a square given up on as one that failed', async () => {
		const { router, squares } = routerOver([PATH]);
		const controller = new AbortController();
		controller.abort();

		await router.route(leg(at(47.718), at(47.721)), controller.signal);
		const route = await answer(router, leg(at(47.718), at(47.721)));

		expect(squares.asked).toHaveLength(2);
		expect(route.snap).toEqual({ status: 'snapped' });
	});

	it('offers the other side of a loop beside the shorter way', async () => {
		const { router } = routerOver([PATH, loopAt(WEST + 0.002)]);

		const route = await answer(router, FROM_FIRST_TO_LAST);

		expect(route.coordinates.every((point) => point.longitude === WEST)).toBe(true);
		expect(route.alternatives).toHaveLength(1);
		const [other] = route.alternatives;
		expect(
			other?.coordinates.some((point) => Math.abs(point.longitude - (WEST + 0.002)) < 1e-9)
		).toBe(true);
		expect(other?.distanceMeters).toBeGreaterThan(route.distanceMeters);
		expect(other?.coordinates[0]).toEqual(FROM_FIRST_TO_LAST.start);
		expect(other?.coordinates.at(-1)).toEqual(FROM_FIRST_TO_LAST.end);
	});

	it('offers two ways at most, the cheapest of three that would do', async () => {
		const { router } = routerOver([
			PATH,
			loopAt(WEST + 0.002),
			loopAt(WEST - 0.002, 30, 200),
			loopAt(WEST - 0.0024, 40, 300)
		]);

		const route = await answer(router, FROM_FIRST_TO_LAST);
		const sides = route.alternatives.map((way) => way.coordinates[2]?.longitude ?? WEST);

		expect(sides.map((side) => Math.round((side - WEST) * 1e4))).toEqual([20, -20]);
	});

	it('offers nothing beside a single way', async () => {
		const { router } = routerOver([PATH]);

		expect((await answer(router, FROM_FIRST_TO_LAST)).alternatives).toEqual([]);
	});

	it('offers a detour up to half as long again as the way drawn, and none longer', async () => {
		// 1.45 and 1.54 times the path's length.
		const within = await answer(
			routerOver([PATH, loopAt(WEST + 0.0024)]).router,
			FROM_FIRST_TO_LAST
		);
		const past = await answer(routerOver([PATH, loopAt(WEST + 0.0027)]).router, FROM_FIRST_TO_LAST);

		expect(within.alternatives).toHaveLength(1);
		expect(past.alternatives).toEqual([]);
	});

	it('takes a road to join two trails', async () => {
		const { router } = routerOver([
			wayThrough(1, 'path', {}, [
				[1, 47.7, WEST],
				[2, 47.703, WEST]
			]),
			wayThrough(2, 'residential', {}, [
				[2, 47.703, WEST],
				[3, 47.712, WEST]
			]),
			wayThrough(3, 'footway', {}, [
				[3, 47.712, WEST],
				[4, 47.715, WEST]
			])
		]);

		const route = await answer(router, leg(at(47.7), at(47.715)));

		expect(route.snap).toEqual({ status: 'snapped' });
		expect(route.coordinates).toHaveLength(4);
	});

	it('takes a path a little longer than the road beside it', async () => {
		const detour = WEST + 0.0055;
		const { router } = routerOver([
			wayThrough(1, 'path', {}, [
				[10, 47.696, WEST],
				[11, 47.7, WEST]
			]),
			wayThrough(2, 'residential', {}, [
				[11, 47.7, WEST],
				[12, 47.709, WEST]
			]),
			wayThrough(3, 'path', {}, [
				[11, 47.7, WEST],
				[13, 47.7045, detour],
				[12, 47.709, WEST]
			]),
			wayThrough(4, 'path', {}, [
				[12, 47.709, WEST],
				[14, 47.713, WEST]
			])
		]);

		const route = await answer(router, leg(at(47.696), at(47.713)));

		expect(route.coordinates).toContainEqual(at(47.7045, detour));
	});

	it('refuses a leg a missing region might have joined, and follows it once the region comes', async () => {
		let now = 0;
		const squares = new ScriptedSquares();
		const west = wayThrough(1, 'path', {}, [
			[1, 47.7, 12.8],
			[2, 47.7, 12.815],
			[3, 47.7, 12.835]
		]);
		const east = wayThrough(2, 'path', {}, [
			[3, 47.7, 12.835],
			[4, 47.702, 12.845],
			[5, 47.7, 12.86]
		]);
		squares.held.set(
			regionKey(at(47.7, 12.8)),
			encodedSquare({ coordinateScale: 1e6, ways: [west] })
		);
		squares.held.set(regionKey(at(47.7, 12.86)), 'unavailable');
		const router = new TrailLegRouter({ squares, inflate: inflateRaw, now: () => now });

		const refused = await answer(router, leg(at(47.7, 12.8), at(47.7, 12.86)));
		const partial = await answer(router, leg(at(47.7, 12.8), at(47.7, 12.835)));
		squares.held.set(
			regionKey(at(47.7, 12.86)),
			encodedSquare({ coordinateScale: 1e6, ways: [west, east] })
		);
		now = 60_000;
		const recovered = await answer(router, leg(at(47.7, 12.8), at(47.7, 12.86)));

		expect(refused.snap).toEqual({ status: 'refused' });
		expect(partial.snap).toEqual({ status: 'snapped' });
		expect(recovered.snap).toEqual({ status: 'snapped' });
		expect(recovered.coordinates).toContainEqual(at(47.702, 12.845));
	});

	it('builds one index for legs over the same regions, and another for other regions', async () => {
		const squares = new ScriptedSquares();
		const far = wayThrough(30, 'path', {}, [
			[30, 47.718, 12.7],
			[31, 47.721, 12.7]
		]);
		squares.held.set(regionKey(at(47.718)), encodedSquare({ coordinateScale: 1e6, ways: [PATH] }));
		squares.held.set(
			regionKey(at(47.718, 12.7)),
			encodedSquare({ coordinateScale: 1e6, ways: [far] })
		);
		const router = new TrailLegRouter({ squares, inflate: inflateRaw, now: () => 0 });

		await router.route(leg(at(47.718), at(47.72)));
		await router.route(leg(at(47.72), at(47.722)));
		const once = router.indexesBuilt;
		await router.route(leg(at(47.718, 12.7), at(47.721, 12.7)));

		expect(once).toBe(1);
		expect(router.indexesBuilt).toBe(2);
	});

	it('names a spot by the hiking route its path belongs to, or by the path’s own name', async () => {
		const route = wayThrough(40, 'path', { name: 'Steig', hikingRoute: ' Salzalpensteig ' }, [
			[40, 47.7, WEST],
			[41, 47.705, WEST]
		]);
		const nameless = wayThrough(41, 'track', {}, [
			[42, 47.71, WEST],
			[43, 47.715, WEST]
		]);
		const { router } = routerOver([PATH, route, nameless]);
		await router.route(leg(at(47.718), at(47.721)));

		expect(router.trailName(at(47.719, WEST + 0.0003))).toBe('Ridge Path');
		expect(router.trailName(at(47.702, WEST))).toBe('Salzalpensteig');
		expect(router.trailName(at(47.712, WEST))).toBeNull();
		expect(router.trailName(at(47.719, WEST + 0.0005))).toBeNull();
	});

	it('names nothing where it has read no region', () => {
		const { router } = routerOver([PATH]);

		expect(router.trailName(at(47.719))).toBeNull();
	});

	it('hands over the graph a leg was routed over, and none where it has read no region', async () => {
		const { router, squares } = routerOver([PATH]);
		await router.route(leg(at(47.718), at(47.721)));
		const asked = squares.asked.length;

		const graph = router.graphAround([at(47.718), at(47.722)]);

		expect(graph?.edges.map((edge) => edge.tags.name)).toEqual(Array(4).fill('Ridge Path'));
		expect(router.graphAround([at(47.718, 13.5)])).toBeNull();
		expect(squares.asked).toHaveLength(asked);
	});

	// A routed path can leave the regions its corridor asked for, and the
	// stretch over a region not held is what goes ungraded, not the line.
	it('hands over what it holds of the graph around a line that leaves the regions read', async () => {
		const { router } = routerOver([PATH]);
		await router.route(leg(at(47.718), at(47.721)));

		const graph = router.graphAround([at(47.718), at(47.722), at(47.722, 13.5)]);

		expect(graph?.edges).toHaveLength(4);
	});

	it('asks a square that failed again at once, once told to forget failures', async () => {
		const squares = new ScriptedSquares();
		squares.held.set(regionKey(at(47.718)), 'unavailable');
		const router = new TrailLegRouter({ squares, inflate: inflateRaw, now: () => 0 });
		const ends = leg(at(47.718), at(47.721));

		await answer(router, ends);
		squares.held.set(regionKey(at(47.718)), encodedSquare({ coordinateScale: 1e6, ways: [PATH] }));
		const resting = await answer(router, ends);
		router.forgetFailures();
		const again = await answer(router, ends);

		expect(resting.snap).toEqual({ status: 'refused' });
		expect(again.snap).toEqual({ status: 'snapped' });
		expect(squares.asked).toHaveLength(2);
	});

	it('refuses a leg whose squares outlast its deadline, and answers nothing for one given up on', async () => {
		const deadline = new AbortController();
		const late = stalledRouter(() => deadline.signal);
		const given = stalledRouter(() => new AbortController().signal);
		const controller = new AbortController();
		const ends = leg(at(47.718), at(47.721));

		const asking = [late.router.route(ends), given.router.route(ends, controller.signal)];
		await Promise.all([late.squares.asked.promise, given.squares.asked.promise]);
		deadline.abort();
		controller.abort();
		const [refused, nothing] = await Promise.all(asking);

		expect(refused).toEqual(straightRoute(ends, { status: 'refused' }));
		expect(nothing).toBeNull();
	});

	// The tile server's own square, cut to these legs' ways: the same answers,
	// to the last digit, as over the whole square, and as an independent
	// reading of the app's router gives over it.
	it.each([
		['acrossTheHill', 216, 2632.6, [[118, 2588.4]]],
		['alongTheValley', 574, 9522.1, [[750, 11535.7]]]
	] as const)(
		'routes the leg %s over the server’s square',
		async (name, points, meters, others) => {
			const ends = ROUTER_LEGS[name];

			const route = await answer(goldenRouter(), ends);

			expect(route.snap).toEqual({ status: 'snapped' });
			expect(route.coordinates).toHaveLength(points);
			expect(route.distanceMeters).toBeCloseTo(meters, 1);
			expect(route.coordinates[0]).toEqual(ends.start);
			expect(route.coordinates.at(-1)).toEqual(ends.end);
			expect(
				route.alternatives.map((way) => [
					way.coordinates.length,
					Math.round(way.distanceMeters * 10) / 10
				])
			).toEqual(others);
		}
	);

	it('leaves a leg of the server’s square straight where an end is far from every way', async () => {
		const route = await answer(goldenRouter(), ROUTER_LEGS.offTheMap);

		expect(route.snap).toEqual({ status: 'unmapped', gap: 'noPathBetween' });
		expect(regionOf(ROUTER_LEGS.offTheMap.end)).toEqual(ROUTER_REGION);
	});
});
