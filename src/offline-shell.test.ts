import { translationAsset, keepTranslation, marker, prefix } from '#lib/app/offline-shell.ts';
import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, it, expect, vi } from 'vitest';
import {
	shellRoute,
	prepare,
	published,
	handoff,
	stable,
	pruneUnused
} from './service-worker/shell.ts';

const version = '123';
const entry = '/_app/immutable/entry/start.js';
const shell = `${version} import("${entry}")`;
const chunk = '/_app/immutable/chunks/lazy.js';
const files = [entry, chunk];
const request = (path: string) => new Request('https://localhost' + path);

function setup() {
	const values = new Map<string, Response>();
	const address = (key: RequestInfo | URL) =>
		typeof key === 'string' ? key : new URL(key instanceof URL ? key.href : key.url).pathname;
	const cache = {
		match: (key: RequestInfo | URL) => Promise.resolve(values.get(address(key))?.clone()),
		delete: (key: RequestInfo | URL) => Promise.resolve(values.delete(address(key))),
		put: (key: RequestInfo | URL, response: Response) => {
			values.set(address(key), response);
			return Promise.resolve();
		},
		addAll: vi.fn((keys: readonly RequestInfo[]) => {
			for (const key of keys) {
				const path = address(key);
				values.set(path, new Response(path === '/' ? shell : path));
			}
			return Promise.resolve();
		})
	};
	return { values, cache, install: () => prepare(cache, version, files, request) };
}

describe('The offline shell', () => {
	it('opens activity and local records offline without intercepting shared documents or arbitrary queries', () => {
		const hike = '/hikes/' + crypto.randomUUID();
		const matches = (path: string) => shellRoute(new URL(path, 'https://localhost'));
		for (const path of [
			'/',
			'/make',
			'/edit',
			'/trails',
			'/hikes',
			'/hikes?view=history',
			'/hikes?view=totals',
			hike,
			hike + '?from=history',
			hike + '?from=totals',
			hike + '?from=totals&record=Longest'
		])
			expect(matches(path)).toBe(true);
		const shared = '/thumseeWalkFixture0001';
		for (const path of [
			shared,
			shared + '/edit',
			shared + '?from=history',
			'/api/hikes' + shared,
			'/hikes?view=history&filter=test',
			hike + '?from=totals&record=private'
		])
			expect(matches(path)).toBe(false);
	});
	it('keeps only selected translations beside a published shell, preserving a rollback and its English fallback', async () => {
		const english = '/_app/immutable/assets/en.abc123.json';
		const german = '/_app/immutable/assets/de.-_abc123.json';
		const portuguese = '/_app/immutable/assets/pt-BR.abc123.json';
		const required = [...files, english, german, portuguese].filter(
			(path) => !translationAsset(path)
		);
		expect(required).toEqual([...files, english]);
		const old = setup(),
			next = setup();
		const versions = new Map([
			[prefix + version, old.cache],
			[prefix + '456', next.cache]
		]);
		const storage = {
			has: (key: string) => Promise.resolve(versions.has(key)),
			open: vi.fn((key: string) => Promise.resolve(versions.get(key) ?? old.cache))
		};
		for (const path of [
			english,
			chunk,
			german + '?filter=private',
			'/api/hikes/',
			'/_app/immutable/assets/zz.abc.json',
			'/private.gpx',
			'https://other.invalid' + german
		]) {
			await keepTranslation(storage, version, path, en);
		}
		await keepTranslation(storage, 'missing', german, en);
		expect(storage.open).not.toHaveBeenCalled();
		await prepare(old.cache, version, required, request);
		await keepTranslation(storage, version, german, en);
		expect(await old.values.get(german)?.clone().json()).toEqual(en);
		expect(old.values.has(portuguese)).toBe(false);
		expect((await published(old.cache, version))?.files).toEqual(required);
		await keepTranslation(storage, '456', german, en);
		expect(next.values.has(german)).toBe(false);
		next.values.set(marker, Response.json({ version, files: required }));
		await keepTranslation(storage, '456', german, en);
		expect(next.values.has(german)).toBe(false);
		await expect(prepare(next.cache, '456', required, request)).rejects.toThrow(
			'Incomplete release'
		);
		expect(await published(next.cache, '456')).toBeUndefined();
		await prepare(old.cache, version, required, request);
		expect(old.cache.addAll).toHaveBeenCalledOnce();
		expect(old.values.has(german)).toBe(true);
		old.values.delete(english);
		expect(await published(old.cache, version)).toBeUndefined();
	});
	it('protects the rollback target if a transition begins during an earlier deletion', async () => {
		const active = { state: 'activated' };
		const registration = {
			active,
			installing: null as object | null,
			waiting: null as object | null
		};
		const safe = () => stable(registration, active);
		const storage = {
			keys: () => Promise.resolve(['other', 'shell-0', 'shell-1', 'shell-2', 'shell-3']),
			delete: vi.fn(() => {
				registration.installing = {};
				return Promise.resolve(true);
			})
		};
		const prune = () => pruneUnused(storage, safe, new Set(['shell-0']), 'shell-3', 'shell-');
		await prune();
		expect(storage.delete.mock.calls).toEqual([['shell-1']]);
		await prune();
		registration.waiting = registration.installing;
		registration.installing = null;
		await prune();
		registration.waiting = null;
		registration.active = { state: 'activating' };
		await prune();
		registration.active.state = 'activated';
		await prune();
		expect(storage.delete).toHaveBeenCalledTimes(1);
	});
	it('requires a reachable marker before skipping the wait and again before claiming clients', async () => {
		const { cache, install } = setup();
		await install();
		const name = 'shell-' + version;
		let reachable = false;
		const storage = {
			match: (key: RequestInfo | URL, options?: MultiCacheQueryOptions) =>
				reachable && options?.cacheName === name ? cache.match(key) : Promise.resolve(undefined)
		};
		const skip = vi.fn(() => Promise.resolve());
		const claim = vi.fn(() => Promise.resolve());
		const advance = (action: typeof skip) =>
			handoff(storage, name, version, new Set(files), action);
		expect(await published(cache, version)).toBeDefined();
		await expect(advance(skip)).rejects.toThrow('no longer available');
		expect(skip).not.toHaveBeenCalled();
		reachable = true;
		await advance(skip);
		expect(skip).toHaveBeenCalledOnce();
		reachable = false;
		await expect(advance(claim)).rejects.toThrow('no longer available');
		expect(claim).not.toHaveBeenCalled();
	});
	it('ignores a named cache and even a full download interrupted before publication', async () => {
		const { values, cache, install } = setup();
		expect(await published(cache, version)).toBeUndefined();
		values.set('/', new Response('wrong'));
		expect(await published(cache, version)).toBeUndefined();
		await cache.addAll(['/', ...files]);
		expect(await published(cache, version)).toBeUndefined();
		await install();
		expect(cache.addAll).toHaveBeenCalledTimes(2);
		expect(await (await published(cache, version))?.shell.text()).toBe(shell);
		expect(await published(cache, 'another')).toBeUndefined();
	});
	it('refuses a root shell whose imports break on a nested offline hike address', async () => {
		const { values, cache, install } = setup();
		await install();
		const preload = `<link rel="modulepreload" href="${entry}">`;
		values.set('/', new Response(preload + shell.replace(entry, '.' + entry)));
		expect(await published(cache, version)).toBeUndefined();
		await install();
		expect(await (await published(cache, version))?.shell.text()).toBe(shell);
	});
	it('accepts a matching payload that the shell preloads without importing', async () => {
		const { values, cache } = setup();
		const payload = '/_app/immutable/entry/payload.js';
		const html = `<link rel="modulepreload" href="${payload}">${shell}`;
		cache.addAll.mockImplementationOnce(() => {
			values.set('/', new Response(html));
			values.set(entry, new Response('script'));
			values.set(payload, new Response('script'));
			return Promise.resolve();
		});
		await prepare(cache, version, [entry, payload], request);
		expect(await (await published(cache, version))?.shell.text()).toBe(html);
	});
	it('repairs missing files, retries after a failed refill and reuses a complete release', async () => {
		const { values, cache, install } = setup();
		await install();
		values.delete(chunk);
		expect(await published(cache, version)).toBeUndefined();
		cache.addAll.mockRejectedValueOnce(new Error('offline'));
		await expect(install()).rejects.toThrow('offline');
		expect(await published(cache, version)).toBeUndefined();
		await install();
		await install();
		expect(cache.addAll).toHaveBeenCalledTimes(3);
		expect(await published(cache, version)).toBeDefined();
	});
	it('never promotes an HTML fallback or replaces a working rollback cache', async () => {
		const { values, cache, install } = setup();
		cache.addAll.mockImplementationOnce(() => {
			values.set('/', new Response(shell));
			values.set(entry, new Response('script'));
			values.set(chunk, new Response('missing', { headers: { 'content-type': 'text/html' } }));
			return Promise.resolve();
		});
		await expect(install()).rejects.toThrow('Incomplete release');
		expect(await published(cache, version)).toBeUndefined();
		await install();
		await expect(prepare(cache, version, [entry, '/another.js'], request)).rejects.toThrow(
			'Different release'
		);
		expect((await published(cache, version))?.files).toEqual(files);
	});
});
