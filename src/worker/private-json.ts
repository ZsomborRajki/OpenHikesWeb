import type { Failure } from './budget.ts';

// Cap the stream as well as the decoded query. A chunked request need
// not announce its size, and a client can disappear partway through.
export async function readBody(request: Request | Response, maximum = 1024): Promise<unknown> {
	const reader = request.body?.getReader();
	if (!reader) return null;
	const buffer = new Uint8Array(maximum);
	let length = 0;
	try {
		for (;;) {
			const chunk = await reader.read();
			if (chunk.done) break;
			if (length + chunk.value.length > buffer.length) {
				await reader.cancel();
				return null;
			}
			buffer.set(chunk.value, length);
			length += chunk.value.length;
		}
		return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)));
	} catch {
		return null;
	}
}

export function checkRequest(request: Request): Failure | null {
	const origin = request.headers.get('origin');
	if (
		(origin !== null && origin !== new URL(request.url).origin) ||
		request.headers.get('sec-fetch-site') === 'cross-site'
	)
		return { status: 403, problem: 'forbidden' };
	const mime = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
	return mime === 'application/json' ? null : { status: 415, problem: 'unsupportedMediaType' };
}
