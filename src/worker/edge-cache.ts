/** The part of the Cache API the reader uses: Cloudflare's, or a suite's stand-in. */
export interface EdgeCache {
	match(request: Request): Promise<Response | undefined>;
	put(request: Request, response: Response): Promise<void>;
}

export interface CacheDependencies {
	readonly cache: EdgeCache;
	/** Lets the cache be written after the answer has gone. */
	readonly waitUntil: (promise: Promise<unknown>) => void;
}

interface Entry {
	readonly status: 200 | 404;
	readonly text: string;
}

/** Use an endpoint's private origin and one opaque component, never the incoming URL or headers. */
export function edgeCache(dependencies: CacheDependencies, namespace: string, name: string) {
	const key = new Request(`https://${namespace}-cache.openhikes.app/${encodeURIComponent(name)}`);
	return {
		async read(): Promise<Entry | null> {
			try {
				const match = await dependencies.cache.match(key);
				if (match?.status === 200 || match?.status === 404)
					return { status: match.status, text: await match.text() };
			} catch {
				// A cache miss costs a lookup. Losing access to the cache should cost no more.
			}
			return null;
		},
		keep(entry: Entry, seconds: number) {
			const response = new Response(entry.text, {
				status: entry.status,
				headers: { 'cache-control': `max-age=${String(seconds)}` }
			});
			dependencies.waitUntil(dependencies.cache.put(key, response).catch(() => undefined));
		}
	};
}
