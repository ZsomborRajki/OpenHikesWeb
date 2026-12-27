/** Cloudflare's rate limiter, or a suite's stand-in. */
export interface RateLimiter {
	limit(options: { key: string; delta: number }): Promise<{ success: boolean }>;
}

export interface Failure {
	readonly status: number;
	readonly problem: string;
	readonly retryAfterSeconds?: number;
}

/** Each endpoint has a separate limiter binding. Only the network names a counter. */
export async function spend(
	request: Request,
	limiter: RateLimiter,
	delta = 1
): Promise<Failure | null> {
	try {
		const { success } = await limiter.limit({
			key: networkOf(request.headers.get('cf-connecting-ip') ?? ''),
			delta
		});
		return success ? null : { status: 429, problem: 'tooMany', retryAfterSeconds: 60 };
	} catch {
		return { status: 503, problem: 'unavailable', retryAfterSeconds: 30 };
	}
}

/**
 * The network an address counts against: an IPv4 address itself, and the
 * first half of an IPv6 one, since the rest is the subscriber's to choose.
 */
function networkOf(address: string): string {
	if (!address.includes(':')) return address;
	const [front = '', back] = address.split('::');
	const head = front === '' ? [] : front.split(':');
	const tail = back === undefined || back === '' ? [] : back.split(':');
	const zeros = new Array<string>(Math.max(0, 8 - head.length - tail.length)).fill('0');
	return [...head, ...zeros, ...tail].slice(0, 4).join(':');
}
