//
// The Worker: wiring, and nothing else. Its bindings and variables are in
// `wrangler.jsonc`, and its secrets are set with
// `wrangler secret put` (or `.dev.vars` on a laptop) and is never in the
// repository. Without CLOUDKIT_API_TOKEN a hike shared from iOS answers as unavailable.
//

import { route, type StaticFiles, type WorkerRuntime } from './router.ts';

type Environment = WorkerRuntime['bindings'] & {
	readonly ASSETS: StaticFiles;
};

interface WorkerContext {
	waitUntil(promise: Promise<unknown>): void;
}

export default {
	fetch(request: Request, environment: Environment, context: WorkerContext): Promise<Response> {
		return route(request, {
			files: environment.ASSETS,
			bindings: environment,
			cache: {
				async match(key) {
					return (await caches.open('shared-hikes')).match(key);
				},
				async put(key, response) {
					return (await caches.open('shared-hikes')).put(key, response);
				}
			},
			waitUntil: (promise: Promise<unknown>) => context.waitUntil(promise),
			fetch: (lookup: Request) => fetch(lookup),
			now: Date.now,
			subtle: crypto.subtle,
			digest: (bytes) => crypto.subtle.digest('SHA-256', bytes)
		});
	}
};
