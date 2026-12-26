import { edgeCache } from './edge-cache.ts';
import { cacheName } from './private-lookup.ts';
import { jpeg, type Wikimedia } from './wikimedia.ts';

// The signature covers the exact address supplied by Commons and its
// expiry. A visitor may choose only a standard size of this same JPEG.
// The ticket travels with the answer, across cache misses and locations.
const thumbnail =
	/^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/thumb\/([a-f0-9])\/\1[a-f0-9]\/([^/?#]+)\/960px-([^/?#]+)$/;
const original =
	/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([a-f0-9])\/\1[a-f0-9]\/([^/?#]+)$/;
export function photoFile(address: string) {
	const match = thumbnail.exec(address) ?? original.exec(address);
	if (!match || address.length > 1800) return null;
	try {
		const name = decodeURIComponent(match[2] ?? '');
		if (!/^[^/\\?#%<>|\p{C}]+\.jpe?g$/iu.test(name) || new URL(address).href !== address)
			return null;
		return match[3] === undefined || decodeURIComponent(match[3]) === name ? name : null;
	} catch {
		return null;
	}
}

const encoder = new TextEncoder();
function signingKey({ subtle, secret }: Wikimedia) {
	return subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
		'sign',
		'verify'
	]);
}

function encode(value: string) {
	return btoa(value).replaceAll('/', '_').replaceAll('+', '-').replace(/=+$/, '');
}

function decode(value: string) {
	return atob(value.replaceAll('_', '/').replaceAll('-', '+'));
}

export async function ticket(service: Wikimedia, address: string) {
	const expires = service.now() + 86400000;
	const body = String(expires) + '.' + encode(address);
	const signature = await service.subtle.sign(
		'HMAC',
		await signingKey(service),
		encoder.encode('photo-v1:' + body)
	);
	return '/api/photos/' + body + '.' + encode(String.fromCharCode(...new Uint8Array(signature)));
}

async function verified(service: Wikimedia, path: string) {
	const match = /^(\d{13})\.([\w-]{1,2400})\.([\w-]{43})\/(250|960)$/.exec(path);
	if (!match) return null;
	const [, expires = '', encoded = '', signature = '', width = ''] = match;
	if (Number(expires) <= service.now()) return null;
	const bytes = decode(signature);
	if (encode(bytes) !== signature) return null;
	const valid = await service.subtle.verify(
		'HMAC',
		await signingKey(service),
		Uint8Array.from(bytes, (c) => c.charCodeAt(0)),
		encoder.encode('photo-v1:' + expires + '.' + encoded)
	);
	if (!valid) return null;
	const address = decode(encoded);
	if (!photoFile(address)) return null;
	return width === '960' ? new URL(address) : smallPreview(address);
}

function smallPreview(address: string) {
	// Commons returns the original when it is narrower than the requested
	// preview. Its file name can itself begin with “960px-”.
	const unscaled = original.exec(address);
	if (unscaled) {
		const path = address.slice('https://upload.wikimedia.org/wikipedia/commons/'.length);
		return new URL(
			'https://thumb.wikimedia.org/wikipedia/commons/thumb/' +
				path +
				'/250px-' +
				(unscaled[2] ?? '')
		);
	}
	return new URL(address.replace(/\/960px-(?=[^/]+$)/, '/250px-'));
}

export async function picture(service: Wikimedia, path: string) {
	const url = await verified(service, path);
	if (!url) return { status: 404, problem: 'notFound' };
	const scope = 'jpeg-v1';
	const cache = edgeCache(
		service,
		scope,
		await cacheName(service.subtle, service.secret, url.href, scope)
	);
	const entry = await cache.read();
	if (entry && 'picture' in entry && entry.picture.mime === 'image/jpeg') return entry;
	const result = { status: 200, picture: await jpeg(service, url) } as const;
	cache.keep(result, 86400);
	return result;
}
