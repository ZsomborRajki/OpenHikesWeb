import { objectAt, type Fields } from '#lib/hikes/document-fields.ts';
import type { Runtime } from './api.ts';
import { readBody, readBytes } from './private-json.ts';
import { providerRequest } from './private-lookup.ts';
import { admitted, Retry, type WikimediaBudget } from './wikimedia-budget.ts';

export interface Wikimedia extends Runtime<unknown> {
	readonly db: WikimediaBudget;
	readonly subtle: NonNullable<Runtime<unknown>['subtle']>;
	readonly secret: string;
}

export function action(host: string, params: Record<string, string>) {
	const url = new URL('https://' + host + '/w/api.php');
	url.search = new URLSearchParams({
		action: 'query',
		format: 'json',
		formatversion: '2',
		...params
	}).toString();
	return url;
}

function delay(response: Response, now: number, minimum: number) {
	const value = response.headers.get('retry-after') ?? '';
	const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - now) / 1000);
	return Number.isSafeInteger(seconds * 1000 + now) ? Math.max(seconds, minimum) : minimum;
}

async function lookup(service: Wikimedia, url: URL, accept: string) {
	const response = await service.fetch(providerRequest(url, accept, 15000));
	if (response.status !== 200) {
		await response.body?.cancel().catch(() => undefined);
		if (response.status === 429 || response.status === 503 || response.headers.has('retry-after'))
			throw new Retry(delay(response, service.now(), 5), response.status === 429 ? 429 : 503);
		throw new Error('Provider unavailable');
	}
	return response;
}

export function metadata(service: Wikimedia, url: URL): Promise<Fields> {
	return admitted(service.db, service.now, async () => {
		const response = await lookup(service, url, 'application/json');
		const data = objectAt(await readBody(response, 2 * 1024 * 1024), 'answer');
		if (data.error !== undefined) {
			const { code } = objectAt(data.error, 'error');
			if (code === 'no-such-entity' && url.hostname === 'www.wikidata.org')
				return { missing: true };
			const busy =
				code === 'ratelimited' || code === 'cirrussearch-too-busy-error' || code === 'maxlag';
			if (busy || response.headers.has('retry-after'))
				throw new Retry(delay(response, service.now(), 5), code === 'ratelimited' ? 429 : 503);
			throw new Error('Provider refused');
		}
		if (data.errors || data.warnings) throw new Error('Incomplete answer');
		return data;
	});
}

export function jpeg(service: Wikimedia, url: URL) {
	return admitted(service.db, service.now, async () => {
		const response = await lookup(service, url, 'image/jpeg');
		if (response.headers.get('content-type') !== 'image/jpeg') {
			await response.body?.cancel().catch(() => undefined);
			throw new Error('Unexpected image type');
		}
		const bytes = await readBytes(response, 4 * 1024 * 1024);
		if (
			bytes?.[0] !== 255 ||
			bytes[1] !== 216 ||
			bytes[2] !== 255 ||
			bytes.at(-2) !== 255 ||
			bytes.at(-1) !== 217
		)
			throw new Error('Incomplete JPEG');
		return {
			picture: { mime: 'image/jpeg' as const, bytes: bytes.buffer },
			modified: response.headers.get('last-modified')
		};
	});
}
