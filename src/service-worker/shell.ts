// The cache name is allocated before downloading. Only the last write
// publishes a release. Keep its file list so an older worker checking a
// new release can detect an evicted chunk without knowing the new build.
const marker = '/_app/version.json';
type ShellCache = Pick<Cache, 'match' | 'addAll' | 'put' | 'delete'>;

// A preload alone can't make a relative import work under /hikes/. SvelteKit
// preloads the payload too, but imports only the start and app entries here.
function portable(html: string, entries: string[]) {
	const imports = Array.from(
		html.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/gu),
		(match) => match[1]
	);
	return (
		imports.length > 0 &&
		imports.every((path) => path && entries.includes(path)) &&
		entries.every((path) => html.includes(`"${path}"`) || html.includes(`'${path}'`))
	);
}

async function checked(cache: ShellCache, version: string, files: string[]) {
	const shell = await cache.match('/', { ignoreVary: true });
	const html = await shell?.clone().text();
	const entries = files.filter((path) => path.includes('/entry/'));
	if (!html?.includes(version) || !portable(html, entries)) return;
	const valid = await Promise.all(
		files.map(async (path) => {
			const response = await cache.match(path, { ignoreVary: true });
			return response?.ok && !response.headers.get('content-type')?.includes('text/html');
		})
	);
	if (valid.every(Boolean)) return shell;
	return;
}

async function fileList(record: Response | undefined, version: string) {
	if (!record) return;
	const data: unknown = await record.json().catch(() => null);
	if (
		!data ||
		typeof data !== 'object' ||
		!('version' in data) ||
		data.version !== version ||
		!('files' in data) ||
		!Array.isArray(data.files)
	)
		return;
	const files: unknown[] = data.files;
	if (!files.every((path): path is string => typeof path === 'string')) return;
	return files;
}

export async function published(cache: ShellCache, version: string) {
	const files = await fileList(await cache.match(marker), version);
	if (!files) return;
	const shell = await checked(cache, version, files);
	return shell && { shell, files };
}

export async function prepare(
	cache: ShellCache,
	version: string,
	files: string[],
	request: (path: string) => Request
) {
	const ready = await published(cache, version);
	if (ready) {
		// A rollback must never replace a complete release still in use.
		if (ready.files.length !== files.length || files.some((path) => !ready.files.includes(path)))
			throw new Error('Different release');
		return;
	}
	await cache.delete(marker);
	await cache.addAll(['/', ...files].map(request));
	if (!(await checked(cache, version, files))) throw new Error('Incomplete release');
	await cache.put(marker, Response.json({ version, files }));
}

// Cache handles survive deletion of their name. Check the publication
// through CacheStorage immediately before either lifecycle handoff.
export async function handoff(
	storage: Pick<CacheStorage, 'match'>,
	name: string,
	version: string,
	files: Set<string>,
	advance: () => Promise<void>
) {
	const ready = await fileList(await storage.match(marker, { cacheName: name }), version);
	if (ready?.length !== files.size || !Array.from(files).every((path) => ready.includes(path)))
		throw new Error('Offline release no longer available');
	await advance();
}

interface Workers {
	installing: unknown;
	waiting: unknown;
	active: { state: string } | null;
}

export function stable(registration: Workers, worker: unknown) {
	return (
		!registration.installing &&
		!registration.waiting &&
		registration.active === worker &&
		registration.active?.state === 'activated'
	);
}

export async function pruneUnused(
	storage: Pick<CacheStorage, 'keys' | 'delete'>,
	safe: () => boolean,
	retained: Set<string>,
	current: string,
	prefix: string
) {
	if (!safe()) return;
	for (const name of await storage.keys()) {
		if (!name.startsWith(prefix) || name >= current || retained.has(name)) continue;
		if (!safe()) return;
		await storage.delete(name);
	}
}

// Activity links reload the same private page. Only the public root
// shell is in Cache Storage, never an address or a record link.
export function shellRoute({ pathname, search }: URL) {
	if (pathname === '/hikes') return !search || /^\?view=(history|totals)$/.test(search);
	if (/^\/hikes\/[a-f0-9-]{36}$/.test(pathname))
		return (
			!search || /^\?from=(history|totals(?:&record=(Longest|Highest|Steepest))?)$/.test(search)
		);
	return !search && /^\/(?:make|edit|trails)?$/.test(pathname);
}
