import { SvelteMap } from 'svelte/reactivity';
import type { HikeLibrary, LibraryHike, Result, Summary } from '#lib/library/hike-library.ts';
import { type Candidate } from '#lib/library/new-hike.ts';
import { SaveCopy } from '#lib/library/save-copy.svelte.ts';
import { digest } from './digest.ts';

export function savedTint() {
	return getComputedStyle(document.documentElement).getPropertyValue('--saved-route').trim();
}
export function persist() {
	try {
		void navigator.storage.persist().catch(() => undefined);
	} catch {
		// Storage permissions are optional.
	}
}

async function largeCopy({ route, ...hike }: LibraryHike, pause: () => Promise<void> | undefined) {
	const worker = new Worker(new URL('./save-worker.ts', import.meta.url), { type: 'module' });
	try {
		const result = new Promise<Result<Summary>>((resolve) => {
			worker.onerror = worker.onmessageerror = () => resolve({ ok: false, problem: 'unavailable' });
			worker.onmessage = ({ data }: MessageEvent<Result<Summary> | 'persist'>) => {
				if (data === 'persist') persist();
				else resolve(data);
			};
		});
		const batch = 2048;
		for (let i = 0; i < route.length; i += batch) {
			worker.postMessage({ points: route.slice(i, i + batch) });
			await pause();
		}
		worker.postMessage({ hike });
		return await result;
	} finally {
		worker.terminate();
	}
}

export function saveLocal(library: HikeLibrary, pause: () => Promise<void> | undefined) {
	const pending = new SvelteMap<string, Promise<Result<Summary>>>();
	return (candidate: Candidate) =>
		new SaveCopy(candidate, {
			pending,
			digest,
			now: () => new Date(),
			tint: savedTint,
			create: (hike) =>
				hike.route.length > 8192 ? largeCopy(hike, pause) : library.save(hike, null)
		});
}
