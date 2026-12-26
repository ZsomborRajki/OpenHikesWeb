// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://localhost:8765/"}
import { readFileSync } from 'node:fs';
import { it, describe, expect, vi, afterEach } from 'vitest';

describe('Drive failure reports', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.resetModules();
		document.head.replaceChildren();
	});
	it.each([
		['client', 'Missing client ID'],
		['popup', 'Authorization popup closed or blocked'],
		['denied', 'Authorization denied'],
		['scope', 'Authorization scope mismatch'],
		['network', 'List request failed'],
		['list', 'List failed (HTTP 403)'],
		['missing', 'List missing file (HTTP 200)'],
		['id', 'List ID mismatch (HTTP 200)'],
		['download', 'Download failed (HTTP 403)'],
		['bytes', 'Content mismatch (HTTP 200)']
	])('reports only the failed stage and available status for %s', async (failure, message) => {
		document.body.innerHTML = readFileSync('scripts/drive/index.html', 'utf8');
		const input = (name: string) => document.querySelector<HTMLInputElement>(`#${name}`)?.value;
		const raw = 'private test value';
		const initTokenClient = vi.fn(
			({
				callback,
				error_callback,
				scope
			}: {
				callback: (value: unknown) => void;
				error_callback: () => void;
				scope: string;
			}) => ({
				requestAccessToken() {
					if (failure === 'popup') error_callback();
					else if (failure === 'denied')
						callback({ error: 'access_denied', error_description: raw });
					else
						callback({
							access_token: crypto.randomUUID(),
							scope: failure === 'scope' ? scope + ' extra' : scope
						});
				}
			})
		);
		vi.stubGlobal('google', { accounts: { oauth2: { initTokenClient } } });
		const request = vi.fn((url: string) => {
			if (failure === 'network') throw Error(raw);
			if (failure === 'list' || url.endsWith('?alt=media'))
				return new Response(raw, { status: failure === 'bytes' ? 200 : 403 });
			const file = {
				id: failure === 'id' ? 'other' : 'D',
				name: `oh-probe-${input('nonce') ?? ''}-android.txt`
			};
			return Response.json({ files: failure === 'missing' ? [] : [file] });
		});
		vi.stubGlobal('fetch', request);
		await import('./browser.ts');
		document.head.querySelector('script')?.dispatchEvent(new Event('load'));
		const client = document.querySelector<HTMLInputElement>('#client');
		if (client && failure !== 'client') client.value = 'test-client';
		const android = document.querySelector<HTMLInputElement>('#android');
		if (android) android.value = 'D';
		document.querySelector<HTMLButtonElement>('#read')?.click();
		await vi.waitFor(() => expect(input('result')).toBe(`Failed (read). ${message}`));
		if (failure === 'client') expect(initTokenClient).not.toHaveBeenCalled();
		if (failure === 'client' || message.startsWith('Authorization'))
			expect(request).not.toHaveBeenCalled();
	});
});
