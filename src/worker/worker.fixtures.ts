import { WALK_TEXT } from '#lib/hikes/hike.fixtures.ts';
import type { Fetch } from './cloudkit-lookup.ts';
import type { EdgeCache } from './edge-cache.ts';
import type { Digest } from '#lib/hikes/link-id.ts';
import type { LinkBucket } from './link-store.ts';
import type { RateLimiter } from './budget.ts';

/** The single-page app's shell, cut down to what the Worker rewrites. */
export const SHELL =
	'<!doctype html><html><head><title>OpenHikes</title>' +
	'<meta\n\t\t\tname="description"\n\t\t\tcontent="Hikes shared from the OpenHikes app."\n\t\t/>' +
	'</head><body></body></html>';

/** CloudKit's answer to a lookup of a `HikeLink` holding `document`. */
export function cloudKitRecord(document: string = WALK_TEXT, recordType = 'HikeLink'): unknown {
	return {
		records: [
			{
				recordName: 'thumseeWalkFixture0001',
				recordType,
				fields: { document: { value: document, type: 'STRING' } },
				created: { timestamp: 1, userRecordName: '_creator', deviceID: 'device' }
			}
		]
	};
}

/** A stand-in for CloudKit Web Services that answers every lookup with `body` and `status`. */
export function cloudKitAnswering(
	body: unknown,
	status = 200,
	headers: Record<string, string> = {}
): Fetch & { asked: Request[] } {
	const asked: Request[] = [];
	const fetch = (request: Request) => {
		asked.push(request);
		return Promise.resolve(new Response(JSON.stringify(body), { status, headers }));
	};
	return Object.assign(fetch, { asked });
}

/** The Cache API, in memory: what was put, and for how long. */
export class MemoryCache implements EdgeCache {
	readonly stored = new Map<
		string,
		{ status: number; text: string; cacheControl: string | null }
	>();

	match(request: Request): Promise<Response | undefined> {
		const entry = this.stored.get(request.url);
		return Promise.resolve(
			entry === undefined ? undefined : new Response(entry.text, { status: entry.status })
		);
	}

	async put(request: Request, response: Response): Promise<void> {
		this.stored.set(request.url, {
			status: response.status,
			text: await response.text(),
			cacheControl: response.headers.get('cache-control')
		});
	}
}

/** A key a phone could hold, and the id it opens. The Android app's suite pins the same pair. */
export const LINK_KEY = '0123456789abcdef'.repeat(4);
export const LINK_ID = 'ebNqj4YnC5iVeK4bgJgUgA';

export const sha256: Digest = (bytes) => crypto.subtle.digest('SHA-256', bytes);

/** An R2 bucket, in memory: what is under each name, with a save that yields to what is there. */
export class MemoryBucket implements LinkBucket {
	readonly objects = new Map<string, string>();
	/** Set to have every call fail, as a bucket out of reach does. */
	isOutOfReach = false;

	get(key: string): Promise<{ size: number; text(): Promise<string> } | null> {
		if (this.isOutOfReach) return Promise.reject(new Error('unreachable'));
		const text = this.objects.get(key);
		return Promise.resolve(
			text === undefined ? null : { size: text.length, text: () => Promise.resolve(text) }
		);
	}

	put(key: string, value: string, options?: { onlyIf: Headers }): Promise<unknown> {
		if (this.isOutOfReach) return Promise.reject(new Error('unreachable'));
		const yields = options?.onlyIf.get('if-none-match') === '*';
		if (yields && this.objects.has(key)) return Promise.resolve(null);
		this.objects.set(key, value);
		return Promise.resolve({ key });
	}
}

/** A limiter that counts what each network has taken, up to `allowance`. */
export class CountingLimiter implements RateLimiter {
	readonly taken = new Map<string, number>();

	constructor(private readonly allowance = Infinity) {}

	limit({ key, delta }: { key: string; delta: number }): Promise<{ success: boolean }> {
		const taken = this.taken.get(key) ?? 0;
		if (taken >= this.allowance) return Promise.resolve({ success: false });
		this.taken.set(key, taken + delta);
		return Promise.resolve({ success: true });
	}
}
