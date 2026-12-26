// Built in memory by Playwright and never imported into the site.
import { IndexedDBHikeLibrary } from '#lib/library/adapters/indexed-db-hike-library.ts';
import { databaseName } from '#lib/library/adapters/library-database.ts';

const library = new IndexedDBHikeLibrary();
let changes = 0;
library.subscribe(() => {
	changes++;
});
const harness = { library, databaseName, changes: () => changes };
declare global {
	interface Window {
		harness: typeof harness;
	}
}
window.harness = harness;
