import { distanceMeters, isCoordinate, type Coordinate } from '#lib/general/geodesy.ts';
import type { Endpoint, Runtime } from './api.ts';
import type { RateLimiter } from './budget.ts';
import { area, words } from './names.ts';

export interface NameRow extends Coordinate {
	readonly id: string;
	readonly name: string;
	readonly kind: string;
	readonly importance: number;
}

export interface NameDatabase {
	prepare(sql: string): { bind(...values: string[]): { all(): Promise<{ results: NameRow[] }> } };
}

interface Bindings {
	readonly NAMES?: NameDatabase;
	readonly SEARCH_READS?: RateLimiter;
}

interface Query {
	readonly parts: string[];
	readonly near: Coordinate | null;
}

// Cap the stream as well as the decoded query. A chunked request need
// not announce its size, and a client can disappear partway through.
async function readBody(request: Request): Promise<unknown> {
	const reader = request.body?.getReader();
	if (!reader) return null;
	const buffer = new Uint8Array(1024);
	let length = 0;
	try {
		for (;;) {
			const chunk = await reader.read();
			if (chunk.done) break;
			if (length + chunk.value.length > buffer.length) {
				await reader.cancel();
				return null;
			}
			buffer.set(chunk.value, length);
			length += chunk.value.length;
		}
		return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)));
	} catch {
		return null;
	}
}

function coarse(value: unknown): value is Coordinate {
	if (typeof value !== 'object' || !value || !('latitude' in value) || !('longitude' in value))
		return false;
	const { latitude, longitude } = value;
	return (
		typeof latitude === 'number' &&
		typeof longitude === 'number' &&
		isCoordinate(latitude, longitude) &&
		Number.isInteger(latitude * 10) &&
		Number.isInteger(longitude * 10)
	);
}

function query(value: unknown): Query | null {
	if (
		typeof value !== 'object' ||
		!value ||
		!('q' in value) ||
		typeof value.q !== 'string' ||
		value.q.length > 96
	)
		return null;
	const near = 'near' in value ? value.near : null;
	if (near !== null && !coarse(near)) return null;
	const parts = words(value.q);
	if (parts.length > 8 || Array.from(parts.join('')).length < 2) return null;
	return { parts, near };
}

function neighborhood(near: Coordinate) {
	const areas = [];
	for (const y of [-1, 0, 1]) {
		if (Math.abs(near.latitude + y) > 90) continue;
		for (const x of [-1, 0, 1]) {
			areas.push(area(near.latitude + y, near.longitude + x));
		}
	}
	return 'area:(' + areas.join(' OR ') + ')';
}

// Only constant identifiers reach SQL. MATCH receives bound, quoted
// alphanumeric terms. Each posting list is already in importance order.
// Keep independent limits so a common place cannot crowd out a trail.
function select(table: 'places' | 'trails') {
	return `SELECT * FROM (SELECT id,name,kind,latitude,longitude,importance FROM ${table} WHERE ${table} MATCH ? ORDER BY rowid LIMIT 64)`;
}

async function candidates(database: NameDatabase, { parts, near }: Query) {
	const terms = 'terms:(' + parts.map((part) => '"' + part + '"*').join(' ') + ')';
	const patterns = near ? [terms + ' AND ' + neighborhood(near), terms] : [terms];
	const queries = patterns.flatMap(() => [select('places'), select('trails')]);
	const values = patterns.flatMap((pattern) => [pattern, pattern]);
	return (
		await database
			.prepare(queries.join(' UNION ALL '))
			.bind(...values)
			.all()
	).results;
}

function score(row: NameRow, query: Query) {
	const name = words(row.name).join(' ');
	const input = query.parts.join(' ');
	// A short completion like “Hoher Dachstein” should still compete
	// with long compounds beginning “Dachsteinsüdwand…”.
	const match =
		name === input ? 34 : name.startsWith(input) ? 21 : name.includes(' ' + input) ? 12 : 0;
	const distance = query.near ? distanceMeters(query.near, row) : Infinity;
	return row.importance + match + 55 / (1 + distance / 75000);
}

function rank(rows: NameRow[], query: Query) {
	const unique = new Map(rows.map((row) => [row.id, row]));
	const ordered = Array.from(unique.values(), (row) => ({ row, score: score(row, query) })).sort(
		(a, b) => b.score - a.score
	);
	const places = [];
	const trails = [];
	for (const {
		row: { id, name, kind, latitude, longitude }
	} of ordered) {
		const result = { id, name, kind, latitude, longitude };
		if (kind === 'trail') {
			if (trails.length < 5) trails.push({ ...result, relationId: Number(id.slice(1)) });
		} else if (places.length < 5) places.push(result);
	}
	return { places, trails };
}

export function openSearch({ bindings }: Runtime<Bindings>): Endpoint {
	const { NAMES, SEARCH_READS } = bindings;
	if (!NAMES || !SEARCH_READS) throw new Error('Search unavailable');
	return {
		limiter: SEARCH_READS,
		async post(path, request) {
			if (path) return { status: 404, problem: 'notFound' };
			const input = query(await readBody(request));
			if (!input) return { status: 400, problem: 'invalidSearch' };
			return { status: 200, body: rank(await candidates(NAMES, input), input) };
		}
	};
}
