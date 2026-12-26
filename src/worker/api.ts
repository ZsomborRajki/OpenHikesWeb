import { spend, type Failure, type RateLimiter } from './budget.ts';
import { isPictureType, type Picture, type CacheDependencies } from './edge-cache.ts';
import type { Digest } from '#lib/hikes/link-id.ts';

export interface Runtime<Bindings> extends CacheDependencies {
	readonly fetch: (request: Request) => Promise<Response>;
	readonly now: () => number;
	readonly bindings: Bindings;
	readonly digest: Digest;
	readonly subtle?: Pick<SubtleCrypto, 'importKey' | 'sign' | 'verify' | 'digest'>;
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
	readonly picture?: Picture;
}

type Handler = (path: string, request: Request) => Promise<Answer>;

/** GET (including HEAD) and body-only POST lookups share a network budget. */
export type Endpoint = {
	readonly limiter: RateLimiter;
	/** Reject requests from foreign pages before spending the visitor’s budget. */
	readonly checkRequest?: (request: Request) => Failure | null;
	/** The writer checks ownership before spending its separate budget. */
	readonly write?: Handler;
} & (
	| { readonly read: Handler; readonly post?: Handler }
	| { readonly read?: never; readonly post: Handler }
);

type Factory<B> = (runtime: Runtime<B>) => Endpoint;

/** Adding an endpoint also adds its bindings to the type of the Worker's environment. */
export class ApiTable<B = unknown> {
	private readonly entries: ReadonlyMap<string, Factory<B>>;
	constructor(entries: ReadonlyMap<string, Factory<B>> = new Map()) {
		this.entries = entries;
	}
	add<T>(name: string, open: Factory<T>): ApiTable<B & T> {
		const entries = new Map<string, Factory<B & T>>(this.entries);
		entries.set(name, open);
		return new ApiTable(entries);
	}
	bind(runtime: Runtime<B>) {
		return new Map([...this.entries].map(([name, open]) => [name, () => open(runtime)]));
	}
}

function allowed(endpoint: Endpoint): string {
	const methods = endpoint.read === undefined ? [] : ['GET', 'HEAD'];
	if (endpoint.post !== undefined) methods.push('POST');
	if (endpoint.write !== undefined) methods.push('PUT', 'DELETE');
	return methods.join(', ');
}

function lookup(method: string, endpoint: Endpoint): Handler | undefined {
	if (method === 'GET' || method === 'HEAD') return endpoint.read;
	return method === 'POST' ? endpoint.post : undefined;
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
		const read = lookup(request.method, endpoint);
		if (read !== undefined) {
			const refusal = endpoint.checkRequest?.(request) ?? (await spend(request, endpoint.limiter));
			return respond(request, refusal ?? (await read(rest, request)));
		}
		if (endpoint.write !== undefined && (request.method === 'PUT' || request.method === 'DELETE')) {
			return respond(request, await endpoint.write(rest, request));
		}
		return respond(
			request,
			{ status: 405, problem: 'methodNotAllowed' },
			{
				allow: allowed(endpoint)
			}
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
	if (answer.picture !== undefined && answer.status === 200) {
		const { mime, bytes } = answer.picture;
		if (!isPictureType(mime)) throw new Error('Unsupported picture type');
		headers.set('content-type', mime);
		return new Response(request.method === 'HEAD' ? null : bytes, { headers });
	}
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
