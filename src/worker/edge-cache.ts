import { isLinkId } from '#lib/hikes/share-document.ts';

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

export interface Picture {
	readonly mime: 'image/jpeg' | 'image/png' | 'image/webp';
	readonly bytes: ArrayBuffer;
}

export function isPictureType(type: string | null): type is Picture['mime'] {
	return type === 'image/jpeg' || type === 'image/png' || type === 'image/webp';
}

type Entry =
	| { readonly status: 200 | 404; readonly text: string }
	| { readonly status: 200; readonly picture: Picture };

/**
 * Only the existing public hike id can be used directly. Private names
 * must be a lowercase hex HMAC-SHA-256 of the namespace and canonical
 * input, keyed with a Worker secret. Never pass a request URL or headers.
 */
export function edgeCache(dependencies: CacheDependencies, namespace: string, name: string) {
	const valid =
		namespace === 'hike'
			? isLinkId(name)
			: /^[a-z][a-z0-9-]{0,47}$/.test(namespace) && /^[0-9a-f]{64}$/.test(name);
	if (!valid) throw new Error('Invalid edge cache key');
	const key = new Request(`https://${namespace}-cache.openhikes.app/${name}`);
	return {
		async read(): Promise<Entry | null> {
			try {
				const match = await dependencies.cache.match(key);
				if (match?.status !== 200 && match?.status !== 404) return null;
				const mime = match.headers.get('content-type');
				if (match.status === 200 && isPictureType(mime))
					return { status: 200, picture: { mime, bytes: await match.arrayBuffer() } };
				if (mime === null || mime.startsWith('text/plain'))
					return { status: match.status, text: await match.text() };
			} catch {
				// A cache miss costs a lookup. Losing access to the cache should cost no more.
			}
			return null;
		},
		keep(entry: Entry, seconds: number) {
			dependencies.waitUntil(this.save(entry, seconds));
		},
		async save(entry: Entry, seconds: number) {
			const headers = new Headers({ 'cache-control': `max-age=${String(seconds)}` });
			if ('picture' in entry) headers.set('content-type', entry.picture.mime);
			const response = new Response('picture' in entry ? entry.picture.bytes : entry.text, {
				status: entry.status,
				headers
			});
			try {
				await dependencies.cache.put(key, response);
			} catch {
				/* The current reader can still use the answer. */
			}
		}
	};
}
