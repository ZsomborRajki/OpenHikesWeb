const text = new TextEncoder();
const hex = (buffer: ArrayBuffer) =>
	Array.from(new Uint8Array(buffer), (n) => n.toString(16).padStart(2, '0')).join('');

export async function digest(bytes: Uint8Array) {
	return hex(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
}

export function credential(value: string) {
	return /^[a-f0-9]{64}$/.test(value);
}

export async function uploadID(key: string) {
	if (!credential(key)) throw new Error('Invalid key');
	return 'web-' + (await digest(text.encode('openhikes.upload.v1/' + key)));
}

export async function authorID(secret: CryptoKey, key: string) {
	return (
		'web-' +
		hex(await crypto.subtle.sign('HMAC', secret, text.encode('openhikes.author.v1/' + key)))
	);
}
