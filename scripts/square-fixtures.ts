//
// Writes the golden squares in src/lib/routing/fixtures/: the routing
// archive's squares under the two golden hikes, as the tile server has them
// today, cut down to the ways that pass within 300 meters of either hike.
//
//   node scripts/square-fixtures.ts && npx prettier --write src/lib/routing/fixtures
//
// It reads the server through the site's own source, decoder and region
// rule, and writes each square back with the app's writer, so the files are
// squares the server could have served. Everything a breakdown of either
// hike reads is within 25 meters of it, so a breakdown over the cut squares
// is one over the whole ones. The data is OpenStreetMap's, under the ODbL,
// and the README the script writes beside the squares says so.
//

import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { interpolate, distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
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
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { HttpSquareSource } from '#lib/tiles/adapters/http-square-source.ts';
import { squareListingIn, TILE_SERVER } from '#lib/tiles/tile-manifest.ts';

/** How near a hike a way has to pass to be kept. */
const KEPT_WITHIN_METERS = 300;
/** How far apart the points of a hike are that a way is measured from. */
const PROBE_SPACING_METERS = 20;
const THE_WORLD = { south: -90, west: -180, north: 90, east: 180 };

const hikes = [aHike({}, WALK_TEXT), aHike({}, TRAIL_TEXT)];
const source = new HttpSquareSource({
	fetch: (url, init) => fetch(url, init),
	server: TILE_SERVER
});
const archive = await archiveListed();

const regions = new Map<string, TrailGraphRegion>();
for (const { route } of hikes) {
	for (const region of regionsCovering(route).regions)
		regions.set(`${String(region.x)}/${String(region.y)}`, region);
}

const folder = fileURLToPath(GOLDEN_SQUARES);
mkdirSync(folder, { recursive: true });
for (const name of readdirSync(folder)) if (name.endsWith('.bin')) rmSync(`${folder}/${name}`);

const written: string[] = [];
for (const region of regions.values()) {
	const square = await squareOf(region);
	const kept = square.ways.filter(nearAHike(square));
	const file = encodedSquare({ coordinateScale: square.coordinateScale, ways: kept });
	writeFileSync(goldenSquareFile(region), file);
	const line = `12/${String(region.x)}/${String(region.y)}: ${String(kept.length)} of ${String(square.ways.length)} ways, ${String(file.length)} bytes`;
	written.push(line);
	process.stdout.write(`${line}\n`);
}

writeFileSync(`${folder}/README.md`, readme(archive, written));

async function archiveListed(): Promise<string> {
	const response = await fetch(`${TILE_SERVER}/manifest.json`);
	const archive = squareListingIn(await response.json())?.archives.get('routing');
	if (archive === undefined)
		throw new Error('The tile server lists no routing archive this build reads.');
	return archive;
}

async function squareOf(region: TrailGraphRegion): Promise<TrailGraphSquareFile> {
	const outcome = await source.square('routing', region);
	if (outcome.status === 'absent') return { coordinateScale: 1_000_000, ways: [] };
	if (outcome.status === 'unavailable')
		throw new Error(`Square 12/${String(region.x)}/${String(region.y)} is unavailable.`);
	const read = await readTrailGraphSquare(outcome.file, inflateRaw);
	if (!read.ok)
		throw new Error(`Square 12/${String(region.x)}/${String(region.y)} is ${read.problem}.`);
	return read.square;
}

/** Whether a way of `square` passes within `KEPT_WITHIN_METERS` of either hike, at any of its steps. */
function nearAHike(square: TrailGraphSquareFile): (way: { readonly id: number }) => boolean {
	const index = new TrailGraphIndex(regionGraph(square, THE_WORLD), 'walking');
	const near = new Set<number>();
	for (const { route } of hikes) {
		for (const point of probes(route)) {
			index.forEachProjection(point, KEPT_WITHIN_METERS, (edge) => {
				const way = index.edges[edge]?.wayId;
				if (way !== undefined) near.add(way);
			});
		}
	}
	return (way) => near.has(way.id);
}

/** Points along `route`, every leg cut into steps no longer than `PROBE_SPACING_METERS`. */
function* probes(route: readonly Coordinate[]): Generator<Coordinate> {
	for (let leg = 1; leg < route.length; leg += 1) {
		const from = route[leg - 1];
		const to = route[leg];
		if (from === undefined || to === undefined) continue;
		const steps = Math.max(Math.ceil(distanceMeters(from, to) / PROBE_SPACING_METERS), 1);
		for (let step = 0; step <= steps; step += 1) yield interpolate(from, to, step / steps);
	}
}

function readme(archive: string, squares: readonly string[]): string {
	return [
		'# Golden squares',
		'',
		`Squares of the tile server’s routing archive \`${archive}\`, read on ${new Date().toISOString().slice(0, 10)}`,
		'from https://tiles.openhikes.app, under the two golden hikes in `src/lib/hikes/fixtures/`. Each keeps',
		`only the ways that pass within ${String(KEPT_WITHIN_METERS)} m of either hike, whole, written back as the app writes a square.`,
		'`scripts/square-fixtures.ts` writes them.',
		'',
		...squares.map((square) => `- ${square}`),
		'',
		'The data is © OpenStreetMap contributors, available under the Open Database License (ODbL):',
		'https://www.openstreetmap.org/copyright.',
		''
	].join('\n');
}
