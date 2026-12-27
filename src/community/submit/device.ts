import { credential, digest, uploadID } from '../intake/keys.ts';

export interface Selection {
	manifest: object;
	parts: Map<number, Uint8Array>;
}

interface State {
	state: 'notShared' | 'waiting' | 'published';
	missing?: number[];
}

function read(name: string) {
	const value = localStorage.getItem('rehearsal.' + name);
	if (value !== null && !credential(value)) throw new Error('Can’t read the local access key.');
	return value;
}
function ensure(name: string) {
	const present = read(name);
	if (present) return present;
	const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
		n.toString(16).padStart(2, '0')
	).join('');
	localStorage.setItem('rehearsal.' + name, key);
	return key;
}

// The action deadline covers the entire transfer. A shorter deadline
// bounds each fetch, including a stalled response body.
async function request(
	key: string,
	method: string,
	suffix = '',
	options: RequestInit = {},
	signal = AbortSignal.timeout(60000)
) {
	const headers = new Headers(options.headers);
	headers.set('Authorization', 'Bearer ' + key);
	const response = await fetch('/api/community/v1/uploads/' + (await uploadID(key)) + suffix, {
		...options,
		signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
		method,
		headers,
		cache: 'no-store',
		credentials: 'omit',
		redirect: 'error'
	});
	if (response.status === 409)
		throw new Error(
			'Choose the same details and photographs to resume, or withdraw and start again.'
		);
	if (response.status === 422) throw new Error('Check the details and pictures, then try again.');
	if (response.status === 429) throw new Error('Too many requests. Please try again in a minute.');
	if (!response.ok) throw new Error('Couldn’t reach the reviewer. Try again.');
	return (await response.json()) as State;
}

// A stale tab must never withdraw a replacement selected in another tab.
const observed = new Map<string, string | null>();
export async function inspect(source: string) {
	const key = read(source);
	const progress = key ? await request(key, 'GET') : null;
	observed.set(source, key);
	return progress;
}

function current(source: string) {
	const key = read(source);
	if (key !== observed.get(source)) throw new Error('The saved key changed. Check status again.');
	return key;
}

// Serialize only local key operations. An in-flight upload must never
// prevent withdrawal. The server closes the ID against any delayed PUT.
function locked<T>(signal: AbortSignal, action: () => T) {
	return navigator.locks.request(
		'community.keys',
		{ signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) },
		action
	);
}

export async function withdraw(source: string) {
	const signal = AbortSignal.timeout(60000);
	const key = await locked(signal, () => current(source));
	if (!key) throw new Error('Check status again.');
	await request(key, 'DELETE', '', {}, signal);
	await locked(signal, () => {
		if (read(source) === key) localStorage.removeItem('rehearsal.' + source);
	});
}

export type Challenge = (signal: AbortSignal) => Promise<string>;

async function token(challenge: Challenge, action: AbortSignal) {
	const signal = AbortSignal.any([action, AbortSignal.timeout(30000)]);
	signal.throwIfAborted();
	const stopped = new Promise<never>((_, reject) => {
		signal.addEventListener('abort', () => reject(new Error('Verification stopped. Try again.')), {
			once: true
		});
	});
	return Promise.race([challenge(signal), stopped]);
}

export async function submit(
	source: string,
	selection: Selection,
	challenge: Challenge,
	cancel: AbortSignal
) {
	const signal = AbortSignal.any([cancel, AbortSignal.timeout(300000)]);
	const { key, author } = await locked(signal, () => {
		current(source);
		const author = ensure('author');
		const key = ensure(source);
		observed.set(source, key);
		return { key, author };
	});
	const progress = await request(
		key,
		'PUT',
		'',
		{
			headers: { 'Upload-Author': author, 'Upload-Challenge': await token(challenge, signal) },
			body: JSON.stringify(selection.manifest)
		},
		signal
	);
	if (!progress.missing) return progress;
	for (const slot of progress.missing) {
		const part = selection.parts.get(slot);
		if (!part) throw new Error();
		await request(key, 'PUT', '/parts/' + String(slot), { body: new Uint8Array(part) }, signal);
	}
	return request(key, 'POST', '/finish', {}, signal);
}

export async function photoPart(file: File) {
	if (file.size > 16 * 1024 * 1024 || file.type !== 'image/jpeg')
		throw new Error('Choose a JPEG up to 16 MiB.');
	const image = await createImageBitmap(file);
	try {
		// CommunityPublisher.photoMaxPixelSize.
		const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(image.width * scale));
		canvas.height = Math.max(1, Math.round(image.height * scale));
		const context = canvas.getContext('2d');
		if (!context) throw new Error();
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		const blob = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, 'image/jpeg', 0.9)
		);
		if (!blob) throw new Error();
		const bytes = new Uint8Array(await blob.arrayBuffer());
		return { bytes, rawDigest: await digest(bytes), url: URL.createObjectURL(blob) };
	} finally {
		image.close();
	}
}
