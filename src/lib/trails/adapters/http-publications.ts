import { listings, outlines, photos, publication, type Listing } from '../published/publication.ts';
import type { Coordinate } from '#lib/general/geodesy.ts';

type Query = { title: string } | (Coordinate & { radiusMeters: number });

export function httpPublications(send: (url: string, options: RequestInit) => Promise<Response>) {
	const request = requester(send);
	async function json(path: string, signal: AbortSignal, body: unknown) {
		const result = await request(path, signal, body);
		if (!result.ok) throw new Error('Unavailable');
		return result.json() as Promise<unknown>;
	}
	return {
		find: finder(json),
		async lines(ids: string[], signal: AbortSignal) {
			return outlines.parse(await json('outlines', signal, { ids })).items;
		},
		async detail(id: string, signal: AbortSignal) {
			const result = await request('hikes/' + encodeURIComponent(id), signal);
			return result.ok ? publication(id, await result.json()) : null;
		},
		async more(listing: string, cursor: string, signal: AbortSignal) {
			return photos.parse(await json('photos', signal, { listing, cursor }));
		},
		async photo(id: string, index: number, signal: AbortSignal, width: 320 | 1280 = 320) {
			const result = await request(
				'photos/' + id + '/' + String(index) + '/' + String(width),
				signal
			);
			if (!result.ok || result.headers.get('content-type') !== 'image/jpeg')
				throw new Error('Invalid photograph');
			return result.blob();
		}
	};
}

function requester(send: (url: string, options: RequestInit) => Promise<Response>) {
	return async function request(path: string, signal: AbortSignal, body?: unknown) {
		const result = await send('/api/community/v1/' + path, {
			...(body
				? {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify(body)
					}
				: {}),
			cache: 'no-store',
			credentials: 'omit',
			referrerPolicy: 'no-referrer',
			redirect: 'error',
			signal: AbortSignal.any([signal, AbortSignal.timeout(15000)])
		});
		if (!result.ok && result.status !== 404) throw new Error('Unavailable');
		return result;
	};
}

function finder(json: (path: string, signal: AbortSignal, body: unknown) => Promise<unknown>) {
	return async function find(
		query: Query,
		limit: number,
		allows: (row: Listing) => boolean,
		signal: AbortSignal
	) {
		const rows = new Map<string, Listing>();
		const seen = new Set<string>();
		let cursor: string | undefined;
		// Bound work when successive pages consist entirely of blocked authors.
		do {
			let page;
			try {
				page = listings.parse(
					await json('title' in query ? 'search' : 'near', signal, { ...query, limit, cursor })
				);
			} catch (error) {
				signal.throwIfAborted();
				if (!cursor) throw error;
				break;
			}
			signal.throwIfAborted();
			for (const row of page.items) if (allows(row)) rows.set(row.id, row);
			if (!page.next || rows.size >= limit)
				return { items: [...rows.values()].slice(0, limit), partial: false };
			if (seen.has(page.next)) break;
			seen.add(page.next);
			cursor = page.next;
		} while (seen.size < 10);
		return { items: [...rows.values()], partial: true };
	};
}
