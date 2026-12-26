import { parseShareDocument } from '#lib/hikes/share-document.ts';
import { spend, type RateLimiter } from '../../worker/budget.ts';
import { check } from '../mirror/checks.ts';
import { visibleValue, type Edge } from '../mirror/visibility.ts';
import { near, one, outlines, search, Snapshot } from './listings.ts';
import { accept, BadRequest, bodyOf, identifier, type Sign } from './page.ts';
import { photos, picture } from './photos.ts';

interface Reader extends Edge {
	limiter: RateLimiter;
	sign: Sign;
}

function failure(status: number, retry?: number) {
	return Response.json(
		{ problem: status },
		{ status, headers: retry ? { 'retry-after': String(retry) } : {} }
	);
}

async function detail(edge: Reader, s: Snapshot, id: string) {
	const row = await one(s, id);
	if (!row) return null;
	const document = await visibleValue(
		edge,
		{ kind: 'hikes', generation: row.generation, id },
		(bytes) => {
			const parsed = parseShareDocument(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
			check(
				parsed.ok &&
					parsed.document.title === row.title &&
					parsed.document.date === (row.hikeDate ?? '0001-01-01')
			);
			return parsed.document;
		}
	);
	if (!document) return null;
	const sets = await photos(s, { listing: id }, edge.sign);
	if (!sets) return null;
	return { listing: s.track(row), document, photos: sets };
}

async function post(edge: Reader, s: Snapshot, path: string, request: Request) {
	const body = await bodyOf(request);
	switch (path) {
		case 'near':
			return near(s, body, edge.sign);
		case 'search':
			return search(s, body, edge.sign);
		case 'photos':
			return photos(s, body, edge.sign);
		case 'outlines':
			return outlines(s, body);
		default:
			return null;
	}
}

function name(segment: string) {
	try {
		return identifier(decodeURIComponent(segment));
	} catch {
		throw new BadRequest();
	}
}

async function dispatch(edge: Reader, request: Request) {
	const url = new URL(request.url);
	const prefix = '/api/community/v1/';
	if (!url.pathname.startsWith(prefix)) return failure(404);
	accept(!url.search);
	const path = url.pathname.slice(prefix.length);
	const s = new Snapshot(edge.db);
	let answer: unknown;
	if (request.method === 'POST') answer = await post(edge, s, path, request);
	else if (request.method === 'GET') {
		answer = await get(edge, s, path);
		if (answer instanceof Response) return answer;
	} else return failure(405);
	if (!answer) return failure(404);
	const response = Response.json(answer);
	return (await s.current(() => edge.now())) ? response : failure(404);
}

async function handle(edge: Reader, request: Request) {
	try {
		const refused = await spend(request, edge.limiter);
		if (refused) return failure(refused.status, refused.retryAfterSeconds);
		return await dispatch(edge, request);
	} catch (error) {
		return error instanceof BadRequest ? failure(400) : failure(503, 30);
	}
}

export async function readCommunity(edge: Reader, request: Request) {
	const response = await handle(edge, request);
	response.headers.set('cache-control', 'private, no-store');
	response.headers.set('x-content-type-options', 'nosniff');
	response.headers.set('referrer-policy', 'no-referrer');
	return response;
}

async function get(edge: Reader, s: Snapshot, path: string) {
	const [kind, id, slot, width, ...extra] = path.split('/');
	if (kind === 'photos' && id && slot && width && !extra.length)
		return (await picture(edge, id, slot, width)) ?? failure(404);
	if (kind !== 'hikes' || !id || slot !== undefined) return failure(404);
	return await detail(edge, s, name(id));
}
