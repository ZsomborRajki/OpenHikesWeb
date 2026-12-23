//
// The Worker: wiring, and nothing else. Its bindings and variables are in
// `wrangler.jsonc`, and its one secret, CLOUDKIT_API_TOKEN, is set with
// `wrangler secret put` (or `.dev.vars` on a laptop) and is never in the
// repository. Without it every hike answers as unavailable.
//

import { lookUpHikeLink } from './cloudkit-lookup.ts';
import { lookingIn } from './link-lookup.ts';
import { lookUpStoredLink, type LinkBucket } from './link-store.ts';
import type { RateLimiter } from './link-writer.ts';
import { route, type StaticFiles } from './router.ts';

interface Environment {
	readonly ASSETS: StaticFiles;
	/** The hikes shared from Android. */
	readonly HIKE_LINKS: LinkBucket;
	/** What one network may write in a minute. */
	readonly LINK_WRITES: RateLimiter;
	readonly CLOUDKIT_CONTAINER: string;
	readonly CLOUDKIT_ENVIRONMENT: string;
	readonly CLOUDKIT_API_TOKEN?: string;
	/** A stand-in for CloudKit Web Services, for a local check only. */
	readonly CLOUDKIT_ORIGIN?: string;
}

interface WorkerContext {
	waitUntil(promise: Promise<unknown>): void;
}

export default {
	async fetch(
		request: Request,
		environment: Environment,
		context: WorkerContext
	): Promise<Response> {
		const configuration = {
			origin: environment.CLOUDKIT_ORIGIN ?? 'https://api.apple-cloudkit.com',
			container: environment.CLOUDKIT_CONTAINER,
			environment: environment.CLOUDKIT_ENVIRONMENT,
			token: environment.CLOUDKIT_API_TOKEN ?? ''
		};
		return route(request, {
			files: environment.ASSETS,
			cache: await caches.open('shared-hikes'),
			waitUntil: (promise) => context.waitUntil(promise),
			lookUp: lookingIn(
				(id) => lookUpStoredLink(id, environment.HIKE_LINKS),
				(id) => lookUpHikeLink(id, configuration, (lookup) => fetch(lookup))
			),
			links: environment.HIKE_LINKS,
			limiter: environment.LINK_WRITES,
			digest: (bytes) => crypto.subtle.digest('SHA-256', bytes)
		});
	}
};
