import { spend, type Failure, type RateLimiter } from './budget.ts';
import type { CacheDependencies } from './edge-cache.ts';
import type { Digest } from './link-key.ts';

export interface Runtime<Bindings> extends CacheDependencies {
	readonly fetch: (request: Request) => Promise<Response>;
	readonly now: () => number;
	readonly bindings: Bindings;
	readonly digest: Digest;
}

export const SECURITY_HEADERS = {
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'no-referrer',
	'content-security-policy': "frame-ancestors 'none'"
};

interface Answer {
	readonly status: number;
	readonly problem?: string;
	readonly retryAfterSeconds?: number;
	readonly body?: unknown;
}

type Handler = (path: string, request: Request) => Promise<Answer>;

export interface Endpoint {
	readonly limiter: RateLimiter;
	readonly read: Handler;
	/** The writer checks ownership before spending its separate budget. */
	readonly write?: Handler;
}

const MISSING: Failure = { status: 404, problem: 'notFound' };

export async function apiResponse(
	request: Request,
	path: string,
	endpoints: ReadonlyMap<string, () => Endpoint>
): Promise<Response> {
	const [name = ''] = path.split('/', 1);
	const open = endpoints.get(name);
	const rest = path.slice(name.length + 1);
	if (open === undefined) return respond(request, MISSING);
	try {
		const endpoint = open();
		if (request.method === 'GET' || request.method === 'HEAD') {
			const refusal = await spend(request, endpoint.limiter);
			return respond(request, refusal ?? (await endpoint.read(rest, request)));
		}
		if (endpoint.write !== undefined && (request.method === 'PUT' || request.method === 'DELETE')) {
			return respond(request, await endpoint.write(rest, request));
		}
		return respond(
			request,
			{ status: 405, problem: 'methodNotAllowed' },
			{ allow: endpoint.write === undefined ? 'GET, HEAD' : 'GET, HEAD, PUT, DELETE' }
		);
	} catch {
		// A failed binding must never expose an exception containing a secret or the request URL.
		return respond(request, { status: 503, problem: 'unavailable', retryAfterSeconds: 30 });
	}
}

/** Only the edge may keep an answer, so a browser cannot extend the life of a stopped link. */
function respond(request: Request, answer: Answer, extra: Record<string, string> = {}): Response {
	const headers = new Headers({ ...SECURITY_HEADERS, 'cache-control': 'no-store', ...extra });
	if (answer.retryAfterSeconds !== undefined)
		headers.set('retry-after', String(answer.retryAfterSeconds));
	const value = answer.problem === undefined ? answer.body : { problem: answer.problem };
	if (value !== undefined) headers.set('content-type', 'application/json; charset=utf-8');
	return new Response(
		request.method === 'HEAD' || value === undefined ? null : JSON.stringify(value),
		{
			status: answer.status,
			headers
		}
	);
}
