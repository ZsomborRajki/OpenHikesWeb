import { distanceMeters, isCoordinate, type Coordinate } from '#lib/general/geodesy.ts';
import type { Endpoint, Runtime } from './api.ts';
import type { RateLimiter } from './budget.ts';
import { area, words } from './names.ts';

export interface NameRow extends Coordinate {
	readonly id: string;
	readonly terms: string;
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

function neighborhood(near: Coordinate, scale: 1 | 4) {
	const areas = [];
	for (const y of [-1, 0, 1]) {
		if (Math.abs(near.latitude + y / scale) > 90) continue;
		for (const x of [-1, 0, 1]) {
			areas.push(area(near.latitude + y / scale, near.longitude + x / scale, scale));
		}
	}
	return 'area:(' + areas.join(' OR ') + ')';
}

// Only constant identifiers reach SQL. MATCH receives bound, quoted
// alphanumeric terms. Each posting list is already in importance order.
// Keep independent limits so a common place cannot crowd out a trail.
function select(table: 'places' | 'trails', patterns: ReadonlyMap<string, number>) {
	const parts = Array.from(patterns.values(), (limit) => {
		return `SELECT * FROM (SELECT id,name,terms,kind,latitude,longitude,importance FROM ${table} WHERE ${table} MATCH ? ORDER BY rowid LIMIT ${String(limit)})`;
	});
	return 'SELECT * FROM (' + parts.join(' UNION ALL ') + ')';
}

async function candidates(database: NameDatabase, { parts, near }: Query) {
	const terms = 'terms:(' + parts.map((part) => '"' + part + '"*').join(' ') + ')';
	// Even the nearest exact name might rank behind many important
	// continuations. Look up entire names on an independent posting list.
	const exact = 'whole:"' + parts.join('_') + '"';
	const patterns = new Map([
		[exact, 64],
		[terms, 64]
	]);
	if (near) {
		const nearby = ' AND ' + neighborhood(near, 1);
		// A 3×3 degree window alone can have hundreds of “Rundweg” matches.
		patterns.set(exact + nearby, 64);
		patterns.set(terms + nearby, 64);
		patterns.set(terms + ' AND ' + neighborhood(near, 4), 128);
	}
	const sql = select('places', patterns) + ' UNION ALL ' + select('trails', patterns);
	return (
		await database
			.prepare(sql)
			.bind(...patterns.keys(), ...patterns.keys())
			.all()
	).results;
}

function score(row: NameRow, query: Query) {
	const name = row.terms;
	const input = query.parts.join(' ');
	// A short completion like “Hoher Dachstein” should still compete
	// with long compounds beginning “Dachsteinsüdwand…”.
	const match =
		name === input ? 34 : name.startsWith(input) ? 21 : name.includes(' ' + input) ? 12 : 0;
	const distance = query.near ? distanceMeters(query.near, row) : Infinity;
	return row.importance + match + 55 / (1 + distance / 75000);
}

function rank(rows: NameRow[], query: Query) {
	const ordered = rows
		.map((row) => ({ row, score: score(row, query) }))
		.sort((a, b) => b.score - a.score);
	const seen = new Set<string>();
	const places = [];
	const trails = [];
	for (const {
		row: { id, name, kind, latitude, longitude }
	} of ordered) {
		if (seen.has(id)) continue;
		seen.add(id);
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
		checkRequest(request) {
			const origin = request.headers.get('origin');
			if (
				(origin !== null && origin !== new URL(request.url).origin) ||
				request.headers.get('sec-fetch-site') === 'cross-site'
			)
				return { status: 403, problem: 'forbidden' };
			const mime = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
			return mime === 'application/json' ? null : { status: 415, problem: 'unsupportedMediaType' };
		},
		async post(path, request) {
			if (path) return { status: 404, problem: 'notFound' };
			const input = query(await readBody(request));
			if (!input) return { status: 400, problem: 'invalidSearch' };
			return { status: 200, body: rank(await candidates(NAMES, input), input) };
		}
	};
}
