import { translationAsset, prefix, marker } from '#lib/app/offline-shell.ts';
import { shellRoute, prepare, published, stable, pruneUnused, handoff } from './shell.ts';
import { answerMap, mapResource } from '#lib/app/kept-map.ts';
import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';

declare const self: ServiceWorkerGlobalScope;

const current = prefix + version;
const publicFiles = new Set([
	'/manifest.webmanifest',
	'/documents/icon.png',
	'/icon-192.png',
	'/icon-512.png'
]);
for (const { path } of assets) if (path.startsWith('map/icons/')) publicFiles.add('/' + path);
for (const { path } of immutable) if (!translationAsset('/' + path)) publicFiles.add('/' + path);

// The registration check protects the transition. Serialize the cache open
// with any deletion the outgoing worker already started before that check.
function serialized<T>(task: () => Promise<T>) {
	if (typeof navigator === 'undefined' || !('locks' in navigator)) return task();
	return navigator.locks.request('openhikes-shell-lifecycle', task);
}

async function install() {
	const cache = await serialized(() => caches.open(current));
	await prepare(
		cache,
		version,
		[...publicFiles],
		(path) => new Request(path, { cache: 'reload', redirect: 'error', credentials: 'omit' })
	);
	await handoff(caches, current, version, publicFiles, () => self.skipWaiting());
}

self.addEventListener('install', (event) => event.waitUntil(install()));

// An old tab may open a lazy screen for the first time after several
// deploys. Never reload it or drop a build while a client could use it.
const clients = new Map<string, string>();
const safe = () => stable(self.registration, self.serviceWorker);
async function prune() {
	if (!safe()) return;
	const tabs = await self.clients.matchAll({ includeUncontrolled: true });
	const retained = new Set([current]);
	for (const tab of tabs) {
		const name = clients.get(tab.id);
		if (!name) return;
		retained.add(name);
	}
	await serialized(() => pruneUnused(caches, safe, retained, current, prefix));
}
self.addEventListener('message', (event) => {
	if (
		event.source &&
		'id' in event.source &&
		typeof event.data === 'string' &&
		event.data.startsWith(prefix)
	) {
		clients.set(event.source.id, event.data);
		event.waitUntil(prune());
	}
});
self.addEventListener('activate', (event) =>
	event.waitUntil(handoff(caches, current, version, publicFiles, () => self.clients.claim()))
);

// A fresh navigation checks the public version before choosing a shell.
// Existing windows never reload. A slow or failed check keeps this build.
async function navigation(request: Request) {
	const fallback = () => serve(request, '/', '');
	const limit = AbortSignal.timeout(10000);
	const expired = new Promise<undefined>((resolve) =>
		limit.addEventListener('abort', () => resolve(undefined), { once: true })
	);
	const shell = await Promise.race([expired, latest(limit).catch(() => undefined)]);
	return shell ?? fallback();
}
async function latest(signal: AbortSignal) {
	const response = await fetch(marker, {
		credentials: 'omit',
		cache: 'no-store',
		redirect: 'error',
		signal
	});
	const build: unknown = await response.json();
	if (
		!build ||
		typeof build !== 'object' ||
		!('version' in build) ||
		typeof build.version !== 'string' ||
		build.version === version
	)
		return;
	const target = prefix + build.version;
	await self.registration.update();
	const next = self.registration.installing;
	if (next)
		await new Promise<void>((resolve) => {
			const changed = () => {
				if (next.state === 'installing') return;
				next.removeEventListener('statechange', changed);
				resolve();
			};
			next.addEventListener('statechange', changed);
			changed();
		});
	if (next?.state === 'redundant') return;
	if (!(await caches.has(target))) return;
	return (await published(await caches.open(target), build.version))?.shell;
}

async function serve(request: Request, path: string, client: string) {
	// The installation fetch has different Origin and Accept headers
	// from module loads. These public files have one representation.
	const key = path === '/' ? '/' : request;
	const name = clients.get(client) ?? current;
	const marked = name === current || (await caches.match(marker, { cacheName: name }));
	const cached = marked && (await caches.match(key, { cacheName: name, ignoreVary: true }));
	if (cached) return cached;
	if (path.startsWith('/_app/immutable/')) {
		for (const other of await caches.keys()) {
			if (!other.startsWith(prefix) || other === name) continue;
			const old = await caches.match(key, { cacheName: other, ignoreVary: true });
			if (old && (await caches.match(marker, { cacheName: other }))) return old;
		}
	}
	return fetch(request);
}
function remoteMap(request: Request, url: URL) {
	return request.mode === 'cors' && request.cache !== 'no-store' && mapResource(url);
}

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET' || request.headers.has('range')) return;
	const url = new URL(request.url);
	if (url.origin === self.location.origin && request.mode === 'navigate') {
		if (shellRoute(url)) event.respondWith(navigation(request));
		return;
	}
	if (url.search) return;
	if (url.origin !== self.location.origin) {
		if (remoteMap(request, url)) event.respondWith(answerMap(request, url.pathname.slice(1)));
		return;
	}
	if (publicFiles.has(url.pathname) || url.pathname.startsWith('/_app/immutable/')) {
		event.respondWith(serve(request, url.pathname, event.clientId));
	}
});
