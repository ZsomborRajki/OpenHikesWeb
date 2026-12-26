import { IndexedDBHikeLibrary } from '#lib/library/adapters/indexed-db-hike-library.ts';
export const library = new IndexedDBHikeLibrary(
	() => indexedDB,
	() => {
		self.postMessage('persist');
		return Promise.resolve(false);
	}
);
