import { archivesIn, squareListingIn } from '#lib/tiles/tile-manifest.ts';
import type { Version } from '../hike-library.ts';
import { readRequest, transact } from './library-database.ts';
import { validSummary } from '../records.ts';

import {
	MAP_LIMIT,
	TOTAL_LIMIT,
	readIndex,
	resource,
	unpack,
	sizes,
	total,
	write,
	type Pack
} from './map-index.ts';
export interface Snapshot {
	stamp: string | null;
	bytes: number;
	total: number;
	available: Map<string, number>;
	capacity: number;
	shared: Map<string, number>;
	revision: number;
}
interface Revision extends Version {
	stamp: string | null;
}
async function packs(tx: IDBTransaction) {
	return unpack(await readRequest(readIndex(tx)));
}
async function inspect(tx: IDBTransaction, version: Version) {
	const summary = await readRequest(tx.objectStore('summaries').get(version.id));
	if (!validSummary(summary) || summary.revision !== version.revision) throw new Error('conflict');
	const maps = await packs(tx);
	const mine = maps.find((m) => m.owner === version.id);
	const available = sizes(maps);
	const shared = sizes(maps.filter((item) => item !== mine));
	return {
		maps,
		info: {
			stamp: mine?.stamp ?? null,
			bytes: total(mine?.files),
			revision: maps.reduce(
				(latest, map) => Math.max(latest, squareListingIn(JSON.parse(map.manifest))?.revision ?? 0),
				0
			),
			capacity: !mine && maps.length >= 100 ? -1 : TOTAL_LIMIT - total(shared),
			shared,
			total: total(available),
			available
		}
	};
}
export function status(factory: IDBFactory, version: Version) {
	return transact(factory, 'readonly', async (tx) => (await inspect(tx, version)).info);
}

export async function forgetMaps(tx: IDBTransaction, owners: Set<string>) {
	if (!owners.size) return;
	const before = await packs(tx);
	const after = before.filter((item) => !owners.has(item.owner));
	if (before.length !== after.length) write(tx, before, after);
}

export interface Download {
	manifest: string;
	paths: string[];
	data: Map<string, ArrayBuffer>;
	stamp: string;
}

// Refuse a stale owner, a simultaneous replacement or reuse of a shared
// tile whose last owner disappeared during the download.
export function replace(
	factory: IDBFactory,
	version: Revision,
	download: Download | null,
	signal: AbortSignal
) {
	return transact(factory, 'readwrite', async (tx) => {
		const { maps, info } = await inspect(tx, version);
		signal.throwIfAborted();
		if (info.stamp !== version.stamp) throw new Error('conflict');
		const after = maps.filter((item) => item.owner !== version.id);
		if (download) {
			const { data, manifest, stamp, paths } = download;
			const files = new Map<string, number>();
			for (const path of paths) {
				const buffer = data.get(path);
				const size = info.available.get(path) ?? buffer?.byteLength;
				if (size === undefined) throw new Error('conflict');
				if (buffer && !info.available.has(path))
					tx.objectStore('settings').add({ id: resource(path), buffer });
				files.set(path, size);
			}
			if (total(files) > MAP_LIMIT) throw new Error('size');
			after.unshift({ owner: version.id, stamp, manifest, files });
		}
		write(tx, maps, after);
		const cancel = () => {
			try {
				tx.abort();
			} catch {
				/* The transaction already committed. */
			}
		};
		signal.addEventListener('abort', cancel, { once: true });
		tx.addEventListener('complete', () => signal.removeEventListener('abort', cancel));
	});
}

function archiveNames(text: string) {
	const manifest: unknown = JSON.parse(text);
	const map = archivesIn(manifest);
	const result = new Map<string, string>(squareListingIn(manifest)?.archives);
	if (map) result.set('basemap', map.basemap.name);
	if (map?.extras) result.set('extras', map.extras.name);
	return result;
}

// Each pack keeps the manifest it actually downloaded. A more recent
// download must not make an older hike disappear when offline.
function lookup(maps: Pack[], path: string) {
	if (maps.some((item) => item.files.has(path))) return path;
	const cut = path.indexOf('/');
	const archive = path.slice(0, cut);
	const names = maps.map((item) => archiveNames(item.manifest));
	// The live style can have advanced without another download. Archive
	// families on the tile server keep their prefix across publications.
	const family = archive.split('-')[0];
	const role =
		names.flatMap((item) => [...item]).find(([, name]) => name === archive)?.[0] ??
		(family === 'planet' ? 'basemap' : family);
	if (!role) return;
	for (const item of names) {
		const name = item.get(role);
		if (!name) continue;
		const alternative = name + path.slice(cut);
		if (maps.some((pack) => pack.files.has(alternative))) return alternative;
	}
	return;
}

export function kept(factory: IDBFactory, path: string) {
	return transact(factory, 'readonly', async (tx) => {
		if (path !== 'manifest.json') {
			const file = await storedTile(tx, path);
			if (file) return file;
		}

		const maps = await packs(tx);
		if (path === 'manifest.json') return maps[0]?.manifest;
		const found = lookup(maps, path);
		if (!found || found === path) return;
		return storedTile(tx, found);
	});
}
async function storedTile(tx: IDBTransaction, path: string) {
	const row = await readRequest(tx.objectStore('settings').get(resource(path)));
	if (row && typeof row === 'object' && 'buffer' in row && row.buffer instanceof ArrayBuffer)
		return row.buffer;
	return;
}
