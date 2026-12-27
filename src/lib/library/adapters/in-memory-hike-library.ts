import type { Records } from '../records.ts';
import { LibraryStore } from './library-store.ts';

export class InMemoryHikeLibrary extends LibraryStore {
	readonly #rows = new Map<string, Records>();
	#serial = 0;
	protected revision() {
		return String(++this.#serial);
	}
	protected summaries() {
		return Promise.resolve(
			structuredClone(
				Array.from(this.#rows.values(), (row) => row.summary).sort((a, b) => (a.id < b.id ? -1 : 1))
			)
		);
	}
	protected read(id: string) {
		return Promise.resolve(structuredClone(this.#rows.get(id) ?? null));
	}
	protected write(id: string, revision: string | null, next: Records | null) {
		if ((this.#rows.get(id)?.summary.revision ?? null) !== revision) throw new Error('conflict');
		if (next) this.#rows.set(id, structuredClone(next));
		else this.#rows.delete(id);
		return Promise.resolve();
	}
}
