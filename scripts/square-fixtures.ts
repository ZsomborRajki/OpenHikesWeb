//
// Writes the golden squares, as the tile server has them today, cut down to
// what the suites read:
//
// - src/lib/routing/fixtures/: the routing archive's squares under the two
//   golden hikes, cut to the ways that pass within 300 meters of either, and
//   the square the leg router is pinned on, cut to the ways within reach of
//   its legs' answers.
// - src/lib/elevation/fixtures/: the elevation archive's squares under the
//   two golden hikes, every post more than 400 meters from either made a post
//   with no height, and the square of the heights the app's own reading was
//   checked at, all but the posts around those points made the same.
//
// - src/lib/trails/fixtures/: two whole squares west of Stuttgart.
//
//   node scripts/square-fixtures.ts && npx prettier --write src/lib/routing/fixtures src/lib/elevation/fixtures src/lib/trails/fixtures
//
// It reads the server through the site's own source, decoders and grids, and
// writes each cut square back with the app's writer, so the files are squares
// the server could have served. A breakdown of either hike reads nothing
// more than 25 meters from it, and the router's legs are routed over the cut
// square and checked to come out exactly as over the whole one, so the
// answers over the cut squares are the answers over the whole. The graph and
// day hikes are OpenStreetMap's, under the ODbL; the heights are the Copernicus
// DEM's; the READMEs the script writes beside the squares say so.
//

import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { distanceMeters, interpolate, type Coordinate } from '#lib/general/geodesy.ts';
import { readElevationSquare, UNKNOWN_HEIGHT } from '#lib/elevation/elevation-square-file.ts';
import {
	encodedElevationSquare,
	GOLDEN_ELEVATION,
	goldenElevationFile,
	PINNED_POINTS
} from '#lib/elevation/elevation-square.fixtures.ts';
import {
	columnsPerSquare,
	placeOf,
	postsAround,
	postsPerDegreeOfLongitude,
	ROWS_PER_SQUARE,
	squareTile,
	type ElevationSquare
} from '#lib/elevation/elevation-square-grid.ts';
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
import { CELLS, GOLDEN_CELLS, goldenCellFile } from '#lib/trails/trail-cell.fixtures.ts';
import { readTrailCell } from '#lib/trails/trail-cell-file.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { HttpSquareSource } from '#lib/tiles/adapters/http-square-source.ts';
import { InMemorySquareSource, squareKey } from '#lib/tiles/adapters/in-memory-square-source.ts';
import { squareListingIn, TILE_SERVER, type SquareSet } from '#lib/tiles/tile-manifest.ts';

/** How near a hike a way has to pass to be kept. */
const KEPT_WITHIN_METERS = 300;
/** How near a hike a post has to stand to keep its height, and near a pinned point. */
const HEIGHTS_WITHIN_METERS = 400;
const PINNED_HEIGHTS_WITHIN_METERS = 100;
/** How near the router's answers a way is kept, widened until the cut square answers as the whole. */
const ROUTER_MARGINS_METERS = [250, 500, 1000];
/** How far apart the points of a line are that a way or a post is measured from. */
const PROBE_SPACING_METERS = 20;
const METERS_PER_DEGREE = 111_195;
const THE_WORLD = { south: -90, west: -180, north: 90, east: 180 };
const COPERNICUS_NOTICE =
	'produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved';

const hikes = [aHike({}, WALK_TEXT), aHike({}, TRAIL_TEXT)];
const source = new HttpSquareSource({
	fetch: (url, init) => fetch(url, init),
	server: TILE_SERVER
});
const archives = await archivesListed();

if (!process.argv.includes('--trails-only')) {
	writeFolder(GOLDEN_SQUARES, await routingSquares(), (lines) =>
		routingReadme(archives.routing, lines)
	);
	writeFolder(GOLDEN_ELEVATION, await elevationSquares(), (lines) =>
		elevationReadme(archives.elevation, lines)
	);
}
writeFolder(GOLDEN_CELLS, await trailCells(), (lines) =>
	[
		'# Golden squares of waymarked day hikes',
		'',
		`Two squares west of Stuttgart from \`${archives.trails}\`, read on ${today()}`,
		'from https://tiles.openhikes.app by `scripts/square-fixtures.ts`, kept whole.',
		'',
		...lines.map((line) => `- ${line}`),
		'',
		'To refresh these squares and the Swift checks on macOS, run from the web repository root:',
		'',
		'```sh',
		'node scripts/square-fixtures.ts --trails-only',
		'python3 scripts/trail-cell-lines.py ../OpenHikes',
		'```',
		'',
		'The iOS checkout must contain the revision named in the script. It reads that revision',
		'with `git show` and runs the app’s decoder and line assembly. Compare the output per file',
		'and update `SWIFT_LINES` in `src/lib/trails/trail-cell-file.test.ts` in `CELLS` order.',
		'Check the named routes in `trail-cell-library.test.ts` against any changed OSM data.',
		'',
		'The data is © OpenStreetMap contributors, available under the Open Database License (ODbL):',
		'https://www.openstreetmap.org/copyright.',
		''
	].join('\n')
);

async function trailCells(): Promise<Written[]> {
	const written: Written[] = [];
	for (const tile of CELLS) {
		const outcome = await source.square('trails', tile);
		if (outcome.status !== 'found')
			throw new Error(`Square ${tileName(tile)} is ${outcome.status}.`);
		const { file } = outcome;
		const read = await readTrailCell(file, inflateRaw);
		if (!read.ok) throw new Error(`Square ${tileName(tile)} is ${read.problem}.`);
		written.push({
			url: goldenCellFile(tile),
			file,
			line: `${tileName(tile)}: ${String(read.relations.length)} relations, ${String(file.length)} bytes`
		});
	}
	return written;
}

async function archivesListed(): Promise<Readonly<Record<Exclude<SquareSet, 'places'>, string>>> {
	const response = await fetch(`${TILE_SERVER}/manifest.json`);
	const listing = squareListingIn(await response.json());
	const routing = listing?.archives.get('routing');
	const elevation = listing?.archives.get('elevation');
	const trails = listing?.archives.get('trails');
	if (trails === undefined || routing === undefined || elevation === undefined)
		throw new Error('The tile server lists no archive of a set this build reads.');
	return { routing, elevation, trails };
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

// MARK: The heights

async function elevationSquares(): Promise<Written[]> {
	const areas = [
		...hikes.map(({ route }) => ({ points: [...probes(route)], meters: HEIGHTS_WITHIN_METERS })),
		{ points: PINNED_POINTS, meters: PINNED_HEIGHTS_WITHIN_METERS }
	];
	const squares = new Map<string, { square: ElevationSquare; kept: Set<number> }>();
	for (const { points, meters } of areas) {
		for (const point of points) {
			for (const [square, index] of postsWithin(point, meters)) {
				const key = `${String(square.row)}/${String(square.column)}`;
				const entry = squares.get(key) ?? { square, kept: new Set<number>() };
				entry.kept.add(index);
				squares.set(key, entry);
			}
		}
	}
	const written: Written[] = [];
	for (const { square, kept } of squares.values()) written.push(await cutHeights(square, kept));
	return written;
}

/** Every post within `meters` of `point` north, south, east or west, by its square and its index there. */
function* postsWithin(point: Coordinate, meters: number): Generator<[ElevationSquare, number]> {
	const around = postsAround(point);
	if (around === null) return;
	const rows = Math.ceil((meters / METERS_PER_DEGREE) * 3600);
	for (let row = around.northWest.row - rows; row <= around.southWest.row + rows; row += 1) {
		const latitude = 90 - row / 3600;
		const perDegree = postsPerDegreeOfLongitude(89 - Math.floor(row / 3600));
		const columns = Math.ceil(
			(meters / (METERS_PER_DEGREE * Math.cos((latitude * Math.PI) / 180))) * perDegree
		);
		const west = Math.floor((point.longitude + 180) * perDegree);
		for (let column = west - columns; column <= west + 1 + columns; column += 1) {
			const { square, index } = placeOf({ row, column });
			yield [square, index];
		}
	}
}

async function cutHeights(square: ElevationSquare, kept: ReadonlySet<number>): Promise<Written> {
	const tile = squareTile(square);
	const outcome = await source.square('elevation', tile);
	if (outcome.status !== 'found') throw new Error(`Square ${tileName(tile)} is ${outcome.status}.`);
	const read = await readElevationSquare(outcome.file, inflateRaw);
	if (!read.ok) throw new Error(`Square ${tileName(tile)} is ${read.problem}.`);
	const { rows, columns, heights } = read.square;
	if (rows !== ROWS_PER_SQUARE || columns !== columnsPerSquare(square.row))
		throw new Error(`Square ${tileName(tile)} is of another size.`);
	const cut = heights.map((height, index) => (kept.has(index) ? height : UNKNOWN_HEIGHT));
	const file = encodedElevationSquare({ rows, columns, heights: cut });
	return {
		url: goldenElevationFile(square),
		file,
		line: `${tileName(tile)}: ${String(kept.size)} of ${String(heights.length)} posts, ${String(file.length)} bytes`
	};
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

function elevationReadme(archive: string, squares: readonly string[]): string {
	return [
		'# Golden squares of heights',
		'',
		`Squares of the tile server’s elevation archive \`${archive}\`, read on ${today()}`,
		'from https://tiles.openhikes.app, written back as the app writes a square by `scripts/square-fixtures.ts`:',
		`those under the two golden hikes in \`src/lib/hikes/fixtures/\`, keeping the heights of the posts within ${String(HEIGHTS_WITHIN_METERS)} m`,
		`of either, and the one of the points the app’s reading was checked at, keeping those within ${String(PINNED_HEIGHTS_WITHIN_METERS)} m of them.`,
		'Every other post is one with no height, as the archive writes ground Copernicus does not give away.',
		'',
		...squares.map((square) => `- ${square}`),
		'',
		'The heights are the Copernicus DEM’s (GLO-30), in whole meters:',
		`${COPERNICUS_NOTICE}.`,
		''
	].join('\n');
}
