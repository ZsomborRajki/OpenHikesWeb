import { linkIdOf, documentDigest } from '#lib/hikes/link-id.ts';
import { linkKeyOf } from './link-key.ts';
import { isLinkId } from '#lib/hikes/share-document.ts';
import type { Endpoint, Runtime } from './api.ts';
import type { RateLimiter } from './budget.ts';
import { lookUpHikeLink } from './cloudkit-lookup.ts';
import { readHike, type ReaderDependencies } from './hike-reader.ts';
import { lookingIn } from './link-lookup.ts';
import { lookUpStoredLink, type LinkBucket } from './link-store.ts';
import { writeLink, type WriterDependencies } from './link-writer.ts';

interface HikeBindings {
	readonly HIKE_LINKS: LinkBucket;
	readonly LINK_WRITES: RateLimiter;
	readonly LINK_READS: RateLimiter;
	readonly CLOUDKIT_CONTAINER: string;
	readonly CLOUDKIT_ENVIRONMENT: string;
	readonly CLOUDKIT_API_TOKEN?: string;
	readonly CLOUDKIT_ORIGIN?: string;
}

export interface HikeDependencies extends ReaderDependencies, WriterDependencies {
	readonly reads: RateLimiter;
}

export function hikeDependencies(runtime: Runtime<HikeBindings>): HikeDependencies {
	const { bindings } = runtime;
	const configuration = {
		origin: bindings.CLOUDKIT_ORIGIN ?? 'https://api.apple-cloudkit.com',
		container: bindings.CLOUDKIT_CONTAINER,
		environment: bindings.CLOUDKIT_ENVIRONMENT,
		token: bindings.CLOUDKIT_API_TOKEN ?? ''
	};
	return {
		cache: runtime.cache,
		waitUntil: runtime.waitUntil,
		lookUp: lookingIn(
			(id) => lookUpStoredLink(id, bindings.HIKE_LINKS),
			(id) => lookUpHikeLink(id, configuration, runtime.fetch)
		),
		links: bindings.HIKE_LINKS,
		limiter: bindings.LINK_WRITES,
		reads: bindings.LINK_READS,
		digest: runtime.digest
	};
}

export function openHikes(runtime: Runtime<HikeBindings>): Endpoint {
	return hikeApi(hikeDependencies(runtime));
}

// Only the key holder can ask for fresh status. Never serve a cached
// viewer document or consult CloudKit after an administrative withdrawal.
async function status(id: string, request: Request, dependencies: HikeDependencies) {
	const key = linkKeyOf(request.headers);
	if (key === null || (await linkIdOf(key, dependencies.digest)) !== id)
		return { status: 403, problem: 'forbidden' };
	const stored = await lookUpStoredLink(id, dependencies.links);
	if (!stored.found && stored.problem === 'unavailable')
		return { status: 503, problem: stored.problem, retryAfterSeconds: stored.retryAfterSeconds };
	const digest = stored.found ? await documentDigest(stored.text, dependencies.digest) : null;
	return { status: 200, body: { linkId: id, digest } };
}
export function hikeApi(dependencies: HikeDependencies): Endpoint {
	return {
		limiter: dependencies.reads,
		write: (id, request) => writeLink(id, request, dependencies),
		async read(id, request) {
			const suffix = '/status';
			if (request.method === 'GET' && id.endsWith(suffix))
				return status(id.slice(0, -suffix.length), request, dependencies);
			const answer = isLinkId(id)
				? await readHike(id, dependencies)
				: ({ status: 'notFound' } as const);
			switch (answer.status) {
				case 'found':
					return { status: 200, body: answer.document };
				case 'notFound':
					return { status: 404, problem: answer.status };
				case 'unreadable':
					return { status: 502, problem: answer.status };
				case 'unavailable':
					return {
						status: 503,
						problem: answer.status,
						retryAfterSeconds: answer.retryAfterSeconds
					};
			}
		}
	};
}
