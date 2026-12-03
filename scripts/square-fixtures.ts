//
// Writes the golden squares, as the tile server has them today, cut down to
// what the suites read:
//
// - src/lib/routing/fixtures/: the routing archive's squares under the two
//   golden hikes, cut to the ways that pass within 300 meters of either, and
//   the square the leg router is pinned on, cut to the ways within reach of
//   its legs' answers.
//
//   node scripts/square-fixtures.ts && npx prettier --write src/lib/routing/fixtures
//
// It reads the server through the site's own source, decoder and region rule, and
// writes each square back with the app's writer, so the files are squares
// the server could have served. A breakdown of either hike reads nothing
// more than 25 meters from it, and the router's legs are routed over the cut
// square and checked to come out exactly as over the whole one, so the
// answers over the cut squares are the answers over the whole. The data is
// OpenStreetMap's, under the ODbL, and the README the script writes beside
// the squares says so.
//

import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { distanceMeters, interpolate, type Coordinate } from '#lib/general/geodesy.ts';
import { aHike, TRAIL_TEXT, WALK_TEXT } from '#lib/hikes/hike.fixtures.ts';
import { TrailGraphIndex } from '#lib/routing/trail-graph-index.ts';
import { regionsCovering, type TrailGraphRegion } from '#lib/routing/trail-graph-grid.ts';
import {
	readTrailGraphSquare,
	type TrailGraphSquareFile
} from '#lib/routing/trail-graph-square-file.ts';
import {
	encodedSquare,
	GOLDEN_SQUARES,
	goldenSquareFile
} from '#lib/routing/trail-graph-square.fixtures.ts';
import { regionGraph } from '#lib/routing/trail-graph.ts';
import { TrailLegRouter, type LegRoute } from '#lib/routing/trail-leg-router.ts';
import { ROUTER_LEGS, ROUTER_REGION } from '#lib/routing/trail-leg-router.fixtures.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { HttpSquareSource } from '#lib/tiles/adapters/http-square-source.ts';
import { InMemorySquareSource, squareKey } from '#lib/tiles/adapters/in-memory-square-source.ts';
import { squareListingIn, TILE_SERVER, type SquareSet } from '#lib/tiles/tile-manifest.ts';

/** How near a hike a way has to pass to be kept. */
const KEPT_WITHIN_METERS = 300;
/** How near the router's answers a way is kept, widened until the cut square answers as the whole. */
const ROUTER_MARGINS_METERS = [250, 500, 1000];
/** How far apart the points of a line are that a way is measured from. */
const PROBE_SPACING_METERS = 20;
const THE_WORLD = { south: -90, west: -180, north: 90, east: 180 };

const hikes = [aHike({}, WALK_TEXT), aHike({}, TRAIL_TEXT)];
const source = new HttpSquareSource({
	fetch: (url, init) => fetch(url, init),
	server: TILE_SERVER
});
const archives = await archivesListed();

writeFolder(GOLDEN_SQUARES, await routingSquares(), (lines) =>
	routingReadme(archives.routing, lines)
);

async function archivesListed(): Promise<Readonly<Record<SquareSet, string>>> {
	const response = await fetch(`${TILE_SERVER}/manifest.json`);
	const routing = squareListingIn(await response.json())?.archives.get('routing');
	if (routing === undefined)
		throw new Error('The tile server lists no routing archive this build reads.');
	return { routing };
}

interface Written {
	readonly url: URL;
	readonly file: Uint8Array;
	readonly line: string;
}

/** Empties `folder` of squares, writes `squares` into it, and its README. */
function writeFolder(
	folder: URL,
	squares: readonly Written[],
	readme: (lines: readonly string[]) => string
): void {
	const path = fileURLToPath(folder);
	mkdirSync(path, { recursive: true });
	for (const name of readdirSync(path)) if (name.endsWith('.bin')) rmSync(`${path}/${name}`);
	for (const { url, file, line } of squares) {
		writeFileSync(url, file);
		process.stdout.write(`${line}\n`);
	}
	writeFileSync(`${path}/README.md`, readme(squares.map(({ line }) => line)));
}

// MARK: The trail graph

async function routingSquares(): Promise<Written[]> {
	const regions = new Map<string, TrailGraphRegion>();
	for (const { route } of hikes) {
		for (const region of regionsCovering(route).regions)
			regions.set(`${String(region.x)}/${String(region.y)}`, region);
	}
	if (regions.has(`${String(ROUTER_REGION.x)}/${String(ROUTER_REGION.y)}`))
		throw new Error('The router’s region is under a golden hike: cut it for both.');
	const written: Written[] = [];
	for (const region of regions.values()) {
		const square = await routingSquareOf(region);
		const near = waysNear(
			square,
			hikes.flatMap(({ route }) => [...probes(route)]),
			KEPT_WITHIN_METERS
		);
		written.push(cutSquare(region, square, near, 'near the golden hikes'));
	}
	written.push(await routerSquare());
	return written;
}

async function routingSquareOf(region: TrailGraphRegion): Promise<TrailGraphSquareFile> {
	const outcome = await source.square('routing', region);
	if (outcome.status === 'absent') return { coordinateScale: 1_000_000, ways: [] };
	if (outcome.status === 'unavailable')
		throw new Error(`Square ${tileName(region)} is unavailable.`);
	const read = await readTrailGraphSquare(outcome.file, inflateRaw);
	if (!read.ok) throw new Error(`Square ${tileName(region)} is ${read.problem}.`);
	return read.square;
}

function cutSquare(
	region: TrailGraphRegion,
	square: TrailGraphSquareFile,
	kept: ReadonlySet<number>,
	why: string
): Written {
	const ways = square.ways.filter((way) => kept.has(way.id));
	const file = encodedSquare({ coordinateScale: square.coordinateScale, ways });
	return {
		url: goldenSquareFile(region),
		file,
		line: `${tileName(region)}: ${String(ways.length)} of ${String(square.ways.length)} ways ${why}, ${String(file.length)} bytes`
	};
}

/**
 * The router's square, cut to the ways within reach of its legs' answers
 * over the whole square: the ways drawn and offered, and room for what the
 * search weighed beside them, widened until the cut square answers alike.
 */
async function routerSquare(): Promise<Written> {
	const square = await routingSquareOf(ROUTER_REGION);
	const whole = await routerAnswers(square);
	const reached = Object.values(ROUTER_LEGS).flatMap(({ start, end }) => [start, end]);
	const drawn = whole.flatMap((answer) => [
		answer.coordinates,
		...answer.alternatives.map((way) => way.coordinates)
	]);
	for (const margin of ROUTER_MARGINS_METERS) {
		const near = waysNear(
			square,
			[...reached, ...drawn.flatMap((line) => [...probes(line)])],
			margin
		);
		const cut = {
			coordinateScale: square.coordinateScale,
			ways: square.ways.filter((way) => near.has(way.id))
		};
		if (JSON.stringify(await routerAnswers(cut)) === JSON.stringify(whole)) {
			return cutSquare(
				ROUTER_REGION,
				square,
				near,
				`within ${String(margin)} m of the router’s legs`
			);
		}
	}
	throw new Error('The router answers otherwise over every cut of its square.');
}

async function routerAnswers(square: TrailGraphSquareFile): Promise<LegRoute[]> {
	const squares = new InMemorySquareSource({
		[squareKey('routing', ROUTER_REGION)]: encodedSquare(square)
	});
	const router = new TrailLegRouter({ squares, inflate: inflateRaw, now: () => 0 });
	const answers: LegRoute[] = [];
	for (const ends of Object.values(ROUTER_LEGS)) {
		const answer = await router.route(ends);
		if (answer === null) throw new Error('A leg was given up on.');
		answers.push(answer);
	}
	return answers;
}

/** The ways of `square` with a step within `meters` of any of `points`. */
function waysNear(
	square: TrailGraphSquareFile,
	points: readonly Coordinate[],
	meters: number
): Set<number> {
	const index = new TrailGraphIndex(regionGraph(square, THE_WORLD), 'walking');
	const near = new Set<number>();
	for (const point of points) {
		index.forEachProjection(point, meters, (edge) => {
			const way = index.edges[edge]?.wayId;
			if (way !== undefined) near.add(way);
		});
	}
	return near;
}

// MARK: Lines and words

/** Points along `line`, every step cut into steps no longer than `PROBE_SPACING_METERS`. */
function* probes(line: readonly Coordinate[]): Generator<Coordinate> {
	for (let step = 1; step < line.length; step += 1) {
		const from = line[step - 1];
		const to = line[step];
		if (from === undefined || to === undefined) continue;
		const parts = Math.max(Math.ceil(distanceMeters(from, to) / PROBE_SPACING_METERS), 1);
		for (let part = 0; part <= parts; part += 1) yield interpolate(from, to, part / parts);
	}
}

function tileName({ zoom, x, y }: { zoom: number; x: number; y: number }): string {
	return `${String(zoom)}/${String(x)}/${String(y)}`;
}

function today(): string {
	return new Date().toISOString().slice(0, 10);
}

function routingReadme(archive: string, squares: readonly string[]): string {
	return [
		'# Golden squares',
		'',
		`Squares of the tile server’s routing archive \`${archive}\`, read on ${today()}`,
		'from https://tiles.openhikes.app, written back as the app writes a square by `scripts/square-fixtures.ts`:',
		`those under the two golden hikes in \`src/lib/hikes/fixtures/\`, keeping only the ways that pass within ${String(KEPT_WITHIN_METERS)} m`,
		'of either, whole, and the one the leg router is pinned on, keeping the ways within reach of its legs.',
		'',
		...squares.map((square) => `- ${square}`),
		'',
		'The data is © OpenStreetMap contributors, available under the Open Database License (ODbL):',
		'https://www.openstreetmap.org/copyright.',
		''
	].join('\n');
}
