//
// One `HikeLink` record, looked up by name in the public CloudKit database
// through CloudKit Web Services, from the Worker and never from the page: the
// API token stays a Worker secret, and a recipient's browser never talks to
// Apple.
//
// A lookup answers 200 even for a name it does not hold, with the reason in
// the record's place, so every answer is read for what it says rather than
// for its status alone.
//

import { isLinkId } from '#lib/hikes/share-document.ts';

export interface CloudKitConfiguration {
	/** "https://api.apple-cloudkit.com"; a stand-in's address in a local check. */
	readonly origin: string;
	readonly container: string;
	/** "production", or "development" while the app's side is being built. */
	readonly environment: string;
	/** An API token for the container. Empty until one is set as the Worker's secret. */
	readonly token: string;
}

export type Lookup =
	| { readonly found: true; readonly text: string }
	| { readonly found: false; readonly problem: 'notFound' | 'unreadable' }
	| { readonly found: false; readonly problem: 'unavailable'; readonly retryAfterSeconds: number };

/** `fetch`, or a stand-in for it. */
export type Fetch = (request: Request) => Promise<Response>;

const RECORD_TYPE = 'HikeLink';
/** How long to ask a caller to wait when CloudKit names no time of its own. */
const DEFAULT_RETRY_SECONDS = 30;

export async function lookUpHikeLink(
	id: string,
	configuration: CloudKitConfiguration,
	fetch: Fetch
): Promise<Lookup> {
	if (!isLinkId(id)) return { found: false, problem: 'notFound' };
	if (configuration.token === '') return unavailable(DEFAULT_RETRY_SECONDS);
	let body: unknown;
	let response: Response;
	try {
		response = await fetch(lookupRequest(id, configuration));
		body = await response.json();
	} catch {
		return unavailable(DEFAULT_RETRY_SECONDS);
	}
	if (!response.ok) return unavailable(retryAfter(body, response));
	return readRecord(body);
}

function lookupRequest(
	id: string,
	{ origin, container, environment, token }: CloudKitConfiguration
): Request {
	const url = new URL(
		`/database/1/${encodeURIComponent(container)}/${encodeURIComponent(environment)}/public/records/lookup`,
		origin
	);
	url.searchParams.set('ckAPIToken', token);
	return new Request(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ records: [{ recordName: id }], desiredKeys: ['document'] })
	});
}

/** The one record a lookup returns: the document, or why there is none. */
function readRecord(body: unknown): Lookup {
	const record = fieldsOf(arrayOf(fieldsOf(body).records)[0]);
	if (record.serverErrorCode === 'NOT_FOUND') return { found: false, problem: 'notFound' };
	if (typeof record.serverErrorCode === 'string') return unavailable(retryAfter(record));
	// A name CloudKit holds under another type is no link, whatever it holds.
	if (record.recordType !== RECORD_TYPE) return { found: false, problem: 'notFound' };
	const document = fieldsOf(fieldsOf(record.fields).document).value;
	return typeof document === 'string'
		? { found: true, text: document }
		: { found: false, problem: 'unreadable' };
}

/** CloudKit's `retryAfter`, in seconds, or the response's own header, or a default. */
function retryAfter(body: unknown, response?: Response): number {
	const named = fieldsOf(body).retryAfter;
	if (typeof named === 'number' && Number.isFinite(named) && named > 0) return Math.ceil(named);
	const header = Number(response?.headers.get('retry-after'));
	return Number.isFinite(header) && header > 0 ? header : DEFAULT_RETRY_SECONDS;
}

function unavailable(retryAfterSeconds: number): Lookup {
	return { found: false, problem: 'unavailable', retryAfterSeconds };
}

function fieldsOf(value: unknown): Readonly<Record<string, unknown>> {
	return typeof value === 'object' && value !== null
		? (value as Readonly<Record<string, unknown>>)
		: {};
}

function arrayOf(value: unknown): readonly unknown[] {
	return Array.isArray(value) ? value : [];
}
