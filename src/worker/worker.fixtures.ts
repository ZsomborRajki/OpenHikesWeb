import { WALK_TEXT } from '#lib/hikes/hike.fixtures.ts';
import type { Fetch } from './cloudkit-lookup.ts';
import type { EdgeCache } from './hike-reader.ts';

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
