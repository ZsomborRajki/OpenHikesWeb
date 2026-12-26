import type { HikeLibrary, LibraryHike, Version } from '#lib/library/hike-library.ts';
import { databaseName } from '#lib/library/adapters/library-database.ts';
import { download, type Job } from '#lib/library/adapters/map-download.ts';
import { replace, status } from '#lib/library/adapters/map-store.ts';

export function offline(library: HikeLibrary) {
	return {
		watch: (refresh: () => void) => library.subscribe(refresh),
		status: (version: Version) => status(indexedDB, version),
		async change(
			version: Version,
			stamp: string | null,
			hike: LibraryHike | null,
			signal: AbortSignal,
			report: Job['report']
		) {
			if (!hike) await replace(indexedDB, { ...version, stamp }, null, signal);
			else {
				if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller)
					throw new Error('worker');
				await navigator.locks.request('openhikes-offline-download', { signal }, () =>
					download(
						{
							factory: indexedDB,
							read: fetch,
							estimate: () => navigator.storage.estimate(),
							random: () => crypto.randomUUID()
						},
						{ ...version, line: hike.route, signal, stamp, report }
					)
				);
			}
			try {
				const channel = new BroadcastChannel(databaseName);
				channel.postMessage(null);
				channel.close();
			} catch {
				/* Another tab still checks the stamp at commit. */
			}
		}
	};
}
