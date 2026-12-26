import { rows } from '../mirror/catalog.ts';
import { routeBytes } from '../mirror/route.ts';
import { authorID, credential, uploadID } from './keys.ts';
import { decodeManifest, type Manifest } from './manifest.ts';
import { missingParts, photoBytes, Problem, writePart, type Draft, type Storage } from './parts.ts';

export interface Intake extends Storage {
	secret: CryptoKey;
	allow(network: string): Promise<boolean>;
	challenge(token: string, network: string): Promise<boolean>;
	withdraw(id: string, key: string): Promise<void>;
}

function reply(status: number, body: unknown = {}) {
	const headers = new Headers({ 'Cache-Control': 'private, no-store' });
	if (status === 429 || status === 503) headers.set('Retry-After', '60');
	return Response.json(body, { status, headers });
}

export async function body(request: Request, max: number) {
	const length = request.headers.get('Content-Length');
	if (length === null || !/^\d+$/.test(length)) throw new Problem(411);
	const size = Number(length);
	if (size > max) throw new Problem(413);
	const reader = request.body?.getReader();
	if (!reader || size === 0) throw new Problem(422);
	const data = new Uint8Array(size);
	let offset = 0;
	for (;;) {
		const part = await reader.read();
		if (part.done) break;
		if (offset + part.value.length > size) {
			await reader.cancel();
			throw new Problem(413);
		}
		data.set(part.value, offset);
		offset += part.value.length;
	}
	if (offset !== size) throw new Problem(422);
	return data;
}

async function reserve(env: Intake, id: string, key: string, network: string, request: Request) {
	const author = request.headers.get('Upload-Author') ?? '';
	const token = request.headers.get('Upload-Challenge');
	if (!credential(author) || author === key || !token || !(await env.challenge(token, network)))
		throw new Problem(403);
	const bytes = await body(request, 64 * 1024);
	let manifest: Manifest;
	try {
		manifest = decodeManifest(bytes);
	} catch {
		throw new Problem(422);
	}
	const record = { ...manifest, author_id: await authorID(env.secret, author) };
	const columns = Object.keys(record);
	const values = Object.values(record);
	await rows(
		env.db,
		`INSERT INTO submissions (id,created_at,${columns.join(',')})
 SELECT ?,unixepoch(),${columns.map(() => '?').join(',')}
 WHERE NOT EXISTS (SELECT 1 FROM submissions WHERE id=?)
 AND NOT EXISTS (SELECT 1 FROM decisions WHERE submission_id=?)`,
		id,
		...values,
		id,
		id
	);
	const [same] = await rows(
		env.db,
		`SELECT 1 FROM submissions WHERE id=? AND ${columns.map((k) => k + ' IS ?').join(' AND ')}
 AND (created_at+86400>unixepoch() OR EXISTS (SELECT 1 FROM notices WHERE submission_id=id))`,
		id,
		...values
	);
	if (!same) throw new Problem(409);
}

interface Submission extends Draft {
	queued: number;
	expired: number;
}
async function find(env: Intake, id: string) {
	const [item] = await rows<Submission>(
		env.db,
		`SELECT *,created_at+86400<=unixepoch() AS expired,
 EXISTS (SELECT 1 FROM notices WHERE submission_id=id) AS queued FROM submissions WHERE id=?`,
		id
	);
	return item;
}

async function closed(env: Intake, id: string) {
	const decisions = await rows<{ action: string }>(
		env.db,
		'SELECT action FROM decisions WHERE submission_id=?',
		id
	);
	const published = decisions.length === 1 && decisions[0]?.action === 'publish';
	return reply(200, { state: published ? 'published' : 'notShared' });
}

async function status(env: Intake, id: string, finish: boolean) {
	const item = await find(env, id);
	if (!item) return closed(env, id);
	if (item.queued) return reply(200, { state: 'waiting' });
	if (item.expired) return reply(200, { state: 'notShared' });
	const missing = await missingParts(env, item);
	if (!finish || missing.length) return reply(finish ? 409 : 200, { state: 'notShared', missing });
	await rows(
		env.db,
		`INSERT INTO notices (submission_id,queued_at)
 SELECT id,unixepoch() FROM submissions WHERE id=? AND created_at+86400>unixepoch()
 AND NOT EXISTS (SELECT 1 FROM notices WHERE submission_id=id)
 AND NOT EXISTS (SELECT 1 FROM decisions WHERE submission_id=id)`,
		id
	);
	return status(env, id, false);
}

async function part(env: Intake, id: string, request: Request, slot: number) {
	const item = await find(env, id);
	if (!item || item.expired || item.queued) throw new Problem(409);
	const raw = await body(request, slot === -1 ? routeBytes : photoBytes);
	await writePart(env, item, slot, raw);
	return reply(200);
}

const path =
	/^\/api\/community\/v1\/uploads\/(web-[0-9a-f]{64})(?:\/(finish|parts\/(-1|[0-9]|[12][0-9]|3[0-5])))?$/;

async function dispatch(request: Request, network: string, env: Intake) {
	if (!network || !(await env.allow(network))) return reply(429);
	const url = new URL(request.url);
	const match = path.exec(url.pathname);
	const id = match?.[1];
	if (!id || url.search) return reply(404);
	const key = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
	if (!key || (await uploadID(key)) !== id) return reply(403);
	return operation(env, request, network, key, match);
}

async function operation(
	env: Intake,
	request: Request,
	network: string,
	key: string,
	match: RegExpExecArray
) {
	const id = String(match[1]);
	const action = match[2];
	if (action === 'finish' && request.method === 'POST') return status(env, id, true);
	if (action && match[3] && request.method === 'PUT')
		return part(env, id, request, Number(match[3]));
	if (action) return reply(405);
	switch (request.method) {
		case 'GET':
			return status(env, id, false);
		case 'DELETE':
			await env.withdraw(id, key);
			return reply(200, { state: 'notShared' });
		case 'PUT':
			await reserve(env, id, key, network, request);
			return status(env, id, false);
		default:
			return reply(405);
	}
}

// Network is supplied by the edge. Sender-controlled headers never select
// a rate-limit bucket or decide whether a challenge succeeded.
export async function intake(request: Request, network: string, env: Intake) {
	try {
		return await dispatch(request, network, env);
	} catch (error) {
		return reply(error instanceof Problem ? error.status : 503);
	}
}
