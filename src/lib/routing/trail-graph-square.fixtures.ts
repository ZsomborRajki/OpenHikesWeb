//
// Squares of the routing archive for the suites: the app's writer
// (TrailGraphSquareFile.swift:156-192), ways built from degrees, and the
// golden squares under `fixtures/`, which `scripts/square-fixtures.ts` cut
// from the server's around the two golden hikes.
//

import { readdirSync, readFileSync } from 'node:fs';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import {
	InMemorySquareSource,
	squareKey,
	type HeldSquare
} from '#lib/tiles/adapters/in-memory-square-source.ts';
import { packedFile, step, strings, varint } from '#lib/tiles/packed-bytes.fixtures.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';
import { loadTrailGraph, type TrailGraphLoad } from './trail-graph-loader.ts';
import {
	TRAIL_TAGS,
	type SquareWay,
	type TrailGraphSquareFile,
	type TrailTags
} from './trail-graph-square-file.ts';

/** Millionths of a degree, the scale the archive is written in. */
const STANDARD_SCALE = 1_000_000;

/** Where the golden squares are kept. */
export const GOLDEN_SQUARES = new URL('./fixtures/', import.meta.url);
/** A golden square's file name: its zoom, column and row. */
const GOLDEN_NAME = /^(\d+)-(\d+)-(\d+)\.bin$/;

/** The file the golden square of `tile` is kept in. */
export function goldenSquareFile({ zoom, x, y }: SquareTile): URL {
	return new URL(`${String(zoom)}-${String(x)}-${String(y)}.bin`, GOLDEN_SQUARES);
}

/** The body the app writes for `square`: ways by id, strings in the order first met. */
export function encodedSquareBody(square: TrailGraphSquareFile): Uint8Array {
	const table: string[] = [];
	const indexOf = (text: string): number => {
		const known = table.indexOf(text);
		if (known >= 0) return known;
		table.push(text);
		return table.length - 1;
	};
	const written: number[] = [];
	let previousWay = 0;
	let previous = { id: 0, latitude: 0, longitude: 0 };
	for (const way of [...square.ways].sort((first, second) => first.id - second.id)) {
		written.push(...step(way.id - previousWay), ...varint(indexOf(way.highway)));
		previousWay = way.id;
		const present = TRAIL_TAGS.filter((tag) => way.tags[tag] !== undefined);
		written.push(...varint(present.reduce((bits, tag) => bits + 2 ** TRAIL_TAGS.indexOf(tag), 0)));
		for (const tag of present) written.push(...varint(indexOf(way.tags[tag] ?? '')));
		written.push(...varint(way.nodes.length));
		for (const node of way.nodes) {
			written.push(
				...step(node.id - previous.id),
				...step(node.latitude - previous.latitude),
				...step(node.longitude - previous.longitude)
			);
			previous = node;
		}
	}
	return Uint8Array.from([
		...varint(square.coordinateScale),
		...strings(table),
		...varint(square.ways.length),
		...written
	]);
}

/** The file the app writes for `square`: the body, packed when that makes it smaller. */
export function encodedSquare(square: TrailGraphSquareFile): Uint8Array {
	return packedFile('OHGS', 1, encodedSquareBody(square));
}

/** A way through `points`, each `[node id, latitude, longitude]` in degrees. */
export function wayThrough(
	id: number,
	highway: string,
	tags: TrailTags,
	points: readonly (readonly [number, number, number])[]
): SquareWay {
	return {
		id,
		highway,
		tags,
		nodes: points.map(([node, latitude, longitude]) => ({
			id: node,
			latitude: Math.round(latitude * STANDARD_SCALE),
			longitude: Math.round(longitude * STANDARD_SCALE)
		}))
	};
}

/** The golden squares, as files by `squareKey`, read the way a source would hold them. */
export function goldenSquares(): Record<string, Uint8Array> {
	const squares: Record<string, Uint8Array> = {};
	for (const name of readdirSync(GOLDEN_SQUARES)) {
		const match = GOLDEN_NAME.exec(name);
		if (match === null) continue;
		const [, zoom, x, y] = match.map(Number);
		const tile = { zoom: zoom ?? 0, x: x ?? 0, y: y ?? 0 };
		squares[squareKey('routing', tile)] = new Uint8Array(readFileSync(goldenSquareFile(tile)));
	}
	return squares;
}

/**
 * Reads the trail graph around a line from the golden squares, with each of
 * `instead` held in place of the square under its key: what a suite hands
 * whatever reads the graph.
 */
export function goldenGraphReader(
	instead: Readonly<Record<string, HeldSquare>> = {}
): (coordinates: Iterable<Coordinate>, signal?: AbortSignal) => Promise<TrailGraphLoad> {
	const squares = new InMemorySquareSource({ ...goldenSquares(), ...instead });
	return (coordinates, signal) =>
		loadTrailGraph(coordinates, { squares, inflate: inflateRaw }, signal);
}
