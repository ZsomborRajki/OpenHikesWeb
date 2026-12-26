import { MAP_LIMIT } from './map-index.ts';
import { TILE_SERVER, squareListingIn } from '#lib/tiles/tile-manifest.ts';
import { mapPlan } from '../map-plan.ts';
import type { LibraryHike, Version } from '../hike-library.ts';
import { replace, status, type Snapshot } from './map-store.ts';

interface Dependencies {
	factory: IDBFactory;
	read: typeof fetch;
	estimate: () => Promise<StorageEstimate>;
	random: () => string;
}
export interface Job extends Version {
	stamp: string | null;
	line: LibraryHike['route'];
	signal: AbortSignal;
	report: (done: number, total: number) => void;
}
const MiB = 1024 * 1024;
async function readFile(read: typeof fetch, path: string, signal: AbortSignal, limit: number) {
	const response = await read(TILE_SERVER + '/' + path, {
		credentials: 'omit',
		cache: 'no-store',
		redirect: 'error',
		referrerPolicy: 'no-referrer',
		signal: AbortSignal.any([signal, AbortSignal.timeout(30000)])
	});
	if (response.status === 204) return new ArrayBuffer(0);
	if (
		response.status !== 200 ||
		!response.body ||
		response.headers.get('content-type')?.includes('text/html')
	)
		throw new Error('network');
	const reader = response.body.getReader();
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let length = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		length += value.byteLength;
		if (length > limit) {
			await reader.cancel();
			throw new Error('size');
		}
		chunks.push(value);
	}
	return new Blob(chunks).arrayBuffer();
}

async function prepare(deps: Dependencies, job: Job) {
	const info = await status(deps.factory, job);
	if (info.stamp !== job.stamp) throw new Error('conflict');
	const space = await deps.estimate();
	const free = (space.quota ?? 0) - (space.usage ?? 0) - 8 * MiB;
	if (info.capacity < 0 || free <= 0) throw new Error('full');
	job.signal.throwIfAborted();
	const bytes = await readFile(deps.read, 'manifest.json', job.signal, 65536);
	const manifest = new TextDecoder().decode(bytes);
	const parsed: unknown = JSON.parse(manifest);
	if ((squareListingIn(parsed)?.revision ?? -1) < info.revision) throw new Error('manifest');
	const paths = mapPlan(parsed, job.line);
	const reused = account(info.available, paths);
	const exclusive = reused - account(info.shared, paths);
	const capacity = Math.min(free, info.capacity - exclusive);
	const missing = paths.filter((path) => !info.available.has(path));
	// Allow for IndexedDB overhead and reject obviously insufficient
	// storage before asking for tiles. Enforce the measured size as we read.
	if (capacity < missing.length * 32768) throw new Error('full');
	if (MAP_LIMIT - reused < missing.length * 32768) throw new Error('size');
	return { manifest, paths, missing, info, capacity, reused };
}

function account(files: Snapshot['available'], paths: string[]) {
	return paths.reduce((sum, path) => sum + (files.get(path) ?? 0), 0);
}
export async function download(deps: Dependencies, job: Job) {
	const { manifest, paths, missing, info, capacity, reused } = await prepare(deps, job);
	const data = new Map<string, ArrayBuffer>();

	let received = 0;
	const stop = new AbortController();
	const signal = AbortSignal.any([stop.signal, job.signal]);
	const queue = missing.values();
	job.report(paths.length - missing.length, paths.length);
	async function next() {
		for (const path of queue) {
			signal.throwIfAborted();
			const file = await readFile(deps.read, path, signal, 8 * MiB);
			received += file.byteLength;
			if (received + reused > MAP_LIMIT) throw new Error('size');
			if (received > capacity) throw new Error('full');
			data.set(path, file);
			job.report(paths.length - missing.length + data.size, paths.length);
		}
	}
	try {
		await Promise.all(Array.from({ length: 4 }, next));
		// An absent tile is a valid ocean or empty square, but an empty
		// world tile means this is not a usable basemap.
		const world = paths.find((path) => path.endsWith('/0/0/0.mvt'));
		if (!world || !(data.get(world)?.byteLength ?? info.available.get(world)))
			throw new Error('network');
		await replace(deps.factory, job, { manifest, paths, data, stamp: deps.random() }, signal);
	} finally {
		stop.abort();
	}
}
