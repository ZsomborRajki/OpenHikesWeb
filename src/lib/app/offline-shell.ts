import { supported, type Catalog } from '#lib/general/catalog.ts';

// The cache name is allocated before downloading. Only the last write
// publishes a release. Keep its file list so an older worker checking a
// new release can detect an evicted chunk without knowing the new build.
export const prefix = 'openhikes-shell-';
export const marker = '/_app/version.json';
export async function fileList(record: Response | undefined, version: string) {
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

// The installed release always includes English and its fallback chunk.
// Only a catalog in the page's build manifest can be added later.
export function translationAsset(path: string) {
	const tag = /^\/_app\/immutable\/assets\/([\w-]+)\.[\w-]+\.json$/.exec(path)?.[1];
	return tag !== undefined && tag !== 'en' && supported(tag);
}

interface Storage {
	has: (name: string) => Promise<boolean>;
	open: (name: string) => Promise<Pick<Cache, 'match' | 'put'>>;
}

// A first visit can read the catalog before the worker takes control.
// Use the page's own release even when a newer worker has just claimed it.
// Store only validated public text, without the request or a preference.
export async function keepTranslation(
	storage: Storage,
	version: string,
	path: string,
	text: Catalog
) {
	const name = prefix + version;
	if (!translationAsset(path) || !(await storage.has(name))) return;
	const cache = await storage.open(name);
	if (!(await fileList(await cache.match(marker), version))) return;
	if (!(await cache.match(path))) await cache.put(path, Response.json(text));
}
