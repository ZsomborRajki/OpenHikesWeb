//
// The Worker: wiring, and nothing else. Its bindings and variables are in
// `wrangler.jsonc`, and its one secret, CLOUDKIT_API_TOKEN, is set with
// `wrangler secret put` (or `.dev.vars` on a laptop) and is never in the
// repository. Without it every hike answers as unavailable.
//

import { lookUpHikeLink } from './cloudkit-lookup.ts';
import { route, type StaticFiles } from './router.ts';

interface Environment {
	readonly ASSETS: StaticFiles;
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
			lookUp: (id) => lookUpHikeLink(id, configuration, (lookup) => fetch(lookup))
		});
	}
};
