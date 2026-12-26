import { IndexedDBHikeLibrary } from '#lib/library/adapters/indexed-db-hike-library.ts';
import type { LibraryHike } from '#lib/library/hike-library.ts';

// StorageManager.persist belongs to Window. Relay the first-save request
// only after the transaction commits, as on the small-line path.
const library = new IndexedDBHikeLibrary(
	() => indexedDB,
	() => {
		self.postMessage('persist');
		return Promise.resolve(false);
	}
);
const route: LibraryHike['route'][number][] = [];
self.onmessage = ({
	data
}: MessageEvent<{ points: LibraryHike['route'] } | { hike: Omit<LibraryHike, 'route'> }>) => {
	if ('points' in data) route.push(...data.points);
	else void library.save({ ...data.hike, route }, null).then((result) => self.postMessage(result));
};
