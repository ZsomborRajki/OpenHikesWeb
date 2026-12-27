import type { Runtime } from './api.ts';

export async function cacheName(
	subtle: NonNullable<Runtime<unknown>['subtle']>,
	secret: string,
	at: unknown,
	scope: string
) {
	const encoder = new TextEncoder();
	const key = await subtle.importKey(
		'raw',
		encoder.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const digest = await subtle.sign('HMAC', key, encoder.encode(scope + ':' + JSON.stringify(at)));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Start with new headers. Override the visitor IP even for subrequests
// whose destination does not use Cloudflare. Never follow a redirect.
export function providerRequest(url: URL, accept: string, timeout: number) {
	return new Request(url, {
		redirect: 'manual',
		cache: 'no-store',
		signal: AbortSignal.timeout(timeout),
		headers: {
			accept,
			'user-agent': 'OpenHikes (https://openhikes.app/support/)',
			'cf-connecting-ip': '0.0.0.0',
			'x-real-ip': '0.0.0.0',
			'x-forwarded-for': '0.0.0.0'
		}
	});
}
