// RouteSquareFile.swift. Group adjacent ways with exactly the same routes
// before simplifying. At the Alps overview most ways are just two points,
// and simplifying each in isolation would leave gaps at every junction.
import { boundedTitle, boundedText } from '#lib/general/bounded-text.ts';
import { longitudeNear } from '#lib/general/geodesy.ts';
import {
	PackedReader,
	PackedFileError,
	readPosition,
	readScale,
	stepped,
	unpackedBody,
	type Inflate
} from '#lib/tiles/packed-bytes.ts';

// As in HikingRoutesStyle.swift, unclassified routes take the local color.
export interface MarkedRoute {
	id: number;
	name: string | null;
	ref: string | null;
	network: number;
	symbol?: string | null;
	color?: string | null;
}

function readRoutes(reader: PackedReader): MarkedRoute[] {
	const strings = reader.readStrings(65536);
	const routes: MarkedRoute[] = [];
	let id = 0;
	for (let left = reader.readCount(32768); left; left--) {
		id = stepped(id, reader.readStep());
		if (id <= 0) throw new PackedFileError('corrupt');
		const tags = new Map<string, string>();
		for (let tagsLeft = reader.readCount(32); tagsLeft; tagsLeft--) {
			tags.set(reader.readIndexedString(strings), reader.readIndexedString(strings));
		}
		const network = ['', 'lwn', 'rwn', 'nwn', 'iwn'].indexOf(tags.get('network') ?? '');
		routes.push({
			id,
			name: boundedTitle(tags.get('name')),
			ref: boundedText(tags.get('ref'), 32),
			network: Math.max(network, 0),
			symbol: boundedTitle(tags.get('osmc:symbol')),
			color: boundedText(tags.get('colour'), 24)
		});
	}
	return routes;
}

type Point = [number, number];
interface Group {
	routes: MarkedRoute[];
	mask: number;
	lines: Point[][];
}

function corrupt(): never {
	throw new PackedFileError('corrupt');
}
function readGroup(
	reader: PackedReader,
	routes: MarkedRoute[],
	groups: Map<string, Group>,
	minimum: number
): Group {
	const network = reader.readCount(4);
	const indices: number[] = [];
	for (let left = reader.readCount(128); left; left--) {
		const index = reader.readCount(routes.length - 1);
		const route = routes[index] ?? corrupt();
		if (route.network >= minimum) indices.push(index);
	}
	const key = String(network) + '/' + indices.join(',');
	const existing = groups.get(key);
	if (existing) return existing;
	const members = indices
		.map((index) => routes[index] ?? corrupt())
		.sort((a, b) => b.network - a.network);
	const bit = (rank: number) => 2 ** Math.max(0, rank - 1);
	const mask = members.reduce((value, route) => value | bit(route.network), 0) || bit(network);
	const group = { routes: members, mask, lines: [] };
	groups.set(key, group);
	return group;
}

// Independent budgets for compressed input and allocated points. The
// largest overview squares carry hundreds of thousands of vertices.
export async function readRouteSquare(
	file: Uint8Array,
	inflate: Inflate,
	minimum = 0
): Promise<Group[]> {
	const reader = new PackedReader(await unpackedBody(file, 'OHRS', 1, inflate, 4 * 1024 * 1024));
	const scale = readScale(reader);
	const routes = readRoutes(reader);
	const cursor = { latitude: 0, longitude: 0 };
	const groups = new Map<string, Group>();
	let budget = 524288;
	for (let left = reader.readCount(262144); left; left--) {
		const group = readGroup(reader, routes, groups, minimum);
		const points: Point[] = [];
		const count = reader.readCount(budget);
		budget -= count;
		for (let i = 0; i < count; i++) {
			readPosition(reader, cursor, scale);
			const lng = cursor.longitude / scale;
			points.push([longitudeNear(lng, points.at(-1)?.[0] ?? lng), cursor.latitude / scale]);
		}
		if (points.length >= 2) group.lines.push(points);
	}
	if (!reader.isAtEnd) throw new PackedFileError('corrupt');
	return [...groups.values()];
}

// Endpoints form an adjacency list. Each way is taken once, in whichever
// direction connects it. A branch starts another run when one end runs out.
export function joined(lines: Point[][]): Point[][] {
	const ends = new Map<string, Point[][]>();
	for (const line of lines) {
		for (const end of [line[0], line.at(-1)]) {
			const key = String(end);
			const neighbors = ends.get(key) ?? [];
			neighbors.push(line);
			ends.set(key, neighbors);
		}
	}
	const used = new Set<Point[]>();
	function extend(run: Point[]) {
		for (;;) {
			const key = String(run.at(-1));
			const next = ends.get(key)?.pop();
			if (!next) return;
			if (used.has(next)) continue;
			used.add(next);
			if (String(next[0]) !== key) next.reverse();
			for (const [i, point] of next.entries()) if (i > 0) run.push(point);
		}
	}
	const runs: Point[][] = [];
	for (const line of lines) {
		if (used.has(line)) continue;
		used.add(line);
		extend(line);
		line.reverse();
		extend(line);
		runs.push(line);
	}
	return runs;
}
