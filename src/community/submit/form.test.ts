// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { afterEach, describe, it, expect, vi } from 'vitest';

function element(id: string) {
	const node = document.getElementById(id);
	if (!node) throw new Error();
	return node;
}
async function settled() {
	await vi.waitFor(() => expect(document.querySelector('[inert]')).toBeNull());
}
async function press(id: string) {
	element(id).click();
	await settled();
}
function value(id: string, text: string) {
	const input = element(id) as HTMLInputElement;
	input.value = text;
	input.dispatchEvent(new Event('change'));
}

async function mount() {
	document.body.innerHTML = readFileSync(import.meta.dirname + '/index.html', 'utf8');
	vi.stubGlobal('crypto', webcrypto);
	vi.stubGlobal('navigator', {
		locks: { request: (_key: string, _options: object, action: () => unknown) => action() }
	});
	vi.stubGlobal('createImageBitmap', () =>
		Promise.resolve({ width: 2000, height: 1000, close: vi.fn() })
	);
	Object.assign(HTMLCanvasElement.prototype, {
		getContext: () => ({ drawImage: vi.fn() }),
		toBlob: (done: (v: unknown) => void) =>
			done({ arrayBuffer: () => Promise.resolve(new Uint8Array([0]).buffer) })
	});
	Object.assign(URL, { createObjectURL: () => 'blob:local', revokeObjectURL: vi.fn() });
	const calls: string[] = [];
	const fetch = vi.fn((url: string, options: RequestInit) => {
		calls.push(url);
		if (url === '/challenge') return Promise.resolve(new Response('local'));
		const missing = options.method === 'PUT' && !url.includes('/parts/') ? [0] : undefined;
		return Promise.resolve(Response.json({ state: 'waiting', missing }));
	});
	vi.stubGlobal('fetch', fetch);
	await import('./demo.ts');
	await settled();
	return { calls, fetch };
}
async function choose(type = 'image/jpeg') {
	Object.defineProperty(element('pictures'), 'files', {
		value: [new File(['a'], 'one.jpg', { type })],
		configurable: true
	});
	element('pictures').dispatchEvent(new Event('change'));
	await settled();
}
async function preview() {
	document.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
	await settled();
}
afterEach(() => {
	localStorage.clear();
	vi.unstubAllGlobals();
	vi.resetModules();
});
describe('Browser upload rehearsal', () => {
	it('previews optional notes and pins, sends missing slots and clears the local key after withdrawal', async () => {
		const { calls } = await mount();
		value('credit', 'Eva');
		await press('share-notes');
		await choose();
		const pin = document.querySelectorAll<HTMLInputElement>('#choices input');
		const lat = pin[0],
			lon = pin[1];
		if (!lat || !lon) throw new Error();
		lat.value = '45';
		await preview();
		expect(element('error').textContent).toContain('both coordinates');
		lon.value = '10';
		await preview();
		expect(element('summary').textContent).toContain('Look for the bridge');
		expect(element('preview').textContent).toMatch(/search\s+engines can index/);
		expect(calls.some((url) => url.includes('/parts/'))).toBe(false);
		await press('back');
		await preview();
		await press('send');
		expect(element('status').textContent).toBe('Waiting for review');
		expect(calls.some((url) => url.endsWith('/parts/0'))).toBe(true);
		await press('refresh');
		await press('withdraw');
		expect(localStorage.getItem('rehearsal.ridge')).toBeNull();
		expect(element('status').textContent).toBe('Not shared');
	});
	it('requires a valid contribution photo and allows retry after an unavailable challenge', async () => {
		const { fetch } = await mount();
		value('source', 'lake');
		await settled();
		value('credit', 'Guest');
		await preview();
		expect(element('error').textContent).toContain('at least one');
		await choose('image/png');
		expect(element('error').textContent).toContain('JPEG');
		await choose();
		await preview();
		expect(element('summary').textContent).toContain('No route');
		expect(element('preview').textContent).toMatch(
			/photos and your credit.*search\s+engines can index/
		);
		fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
		await press('send');
		expect(element('error').textContent).toContain('try again');
		await press('send');
		expect(element('status').textContent).toBe('Waiting for review');
	});
});
