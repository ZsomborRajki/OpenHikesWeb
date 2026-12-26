import { photoCenter } from '#lib/general/photo-square.ts';
import type { Endpoint, Runtime } from './api.ts';
import type { RateLimiter } from './budget.ts';
import { photos, picture } from './commons.ts';
import { edgeCache } from './edge-cache.ts';
import { checkRequest, readBody } from './private-json.ts';
import { cacheName } from './private-lookup.ts';
import { languages, place } from './wikidata.ts';
import type { Wikimedia } from './wikimedia.ts';
import { Retry, type WikimediaBudget } from './wikimedia-budget.ts';

interface Bindings {
	readonly WEATHER_BUDGET?: WikimediaBudget;
	readonly PHOTO_READS?: RateLimiter;
	readonly PLACE_READS?: RateLimiter;
	readonly CACHE_KEY?: string;
}

function open(runtime: Runtime<Bindings>, limiter?: RateLimiter) {
	const { WEATHER_BUDGET: db, CACHE_KEY: secret } = runtime.bindings;
	const { subtle } = runtime;
	if (!db || !secret?.trim() || !limiter || !subtle) throw new Error('Missing binding');
	return { service: { ...runtime, db, secret, subtle }, limiter };
}

async function answer<T>(request: Request, read: () => Promise<T>) {
	if (new URL(request.url).search) return { status: 400, problem: 'invalidRequest' };
	try {
		return await read();
	} catch (error) {
		if (error instanceof Retry)
			return {
				status: error.status,
				problem: error.status === 429 ? 'tooMany' : 'unavailable',
				retryAfterSeconds: error.seconds
			};
		throw error;
	}
}

async function cached(
	service: Wikimedia,
	scope: string,
	key: unknown,
	read: () => Promise<object>
) {
	const cache = edgeCache(
		service,
		scope,
		await cacheName(service.subtle, service.secret, key, scope)
	);
	const entry = await cache.read();
	if (entry?.status === 200 && 'text' in entry)
		return { status: 200, body: JSON.parse(entry.text) as unknown };
	const body = await read();
	if (!('photoIncomplete' in body))
		await cache.save({ status: 200, text: JSON.stringify(body) }, 21600);
	return { status: 200, body };
}

export function openPhotos(runtime: Runtime<Bindings>): Endpoint {
	const { service, limiter } = open(runtime, runtime.bindings.PHOTO_READS);
	return {
		limiter,
		checkRequest(request) {
			if (request.method === 'POST') return checkRequest(request);
			const site = request.headers.get('sec-fetch-site');
			return site === 'cross-site' || site === 'same-site'
				? { status: 403, problem: 'forbidden' }
				: null;
		},
		read: (path, request) => answer(request, () => picture(service, path)),
		post: (path, request) =>
			answer(request, async () => {
				const body = await readBody(request);
				const center =
					body && typeof body === 'object' && 'square' in body ? photoCenter(body.square) : null;
				if (path || !center) return { status: 400, problem: 'invalidSquare' };
				return cached(service, 'photos-v2', center, () => photos(service, center));
			})
	};
}

export function openPlaces(runtime: Runtime<Bindings>): Endpoint {
	const { service, limiter } = open(runtime, runtime.bindings.PLACE_READS);
	return {
		limiter,
		checkRequest,
		post: (id, request) =>
			answer(request, async () => {
				const body = await readBody(request);
				const codes =
					body && typeof body === 'object' && 'languages' in body
						? languages(body.languages)
						: null;
				if (!/^Q[1-9]\d{0,9}$/.test(id) || !codes) return { status: 400, problem: 'invalidPlace' };
				return cached(service, 'places-v2', [id, codes], () => place(service, id, codes));
			})
	};
}
