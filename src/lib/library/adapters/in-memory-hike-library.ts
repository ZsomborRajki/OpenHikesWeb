import type { Records } from '../records.ts';
import { compare, type Change, LibraryStore } from './library-store.ts';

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
	protected read(id: string, byAddress: boolean) {
		const pair = byAddress
			? Array.from(this.#rows.values()).find((row) => row.summary.address === id)
			: this.#rows.get(id);
		return Promise.resolve(structuredClone(pair ?? null));
	}
	protected write(changes: Change[]) {
		const copy = new Map(this.#rows);
		const removed: Records[] = [];
		for (const change of changes) {
			const { id, next } = change;
			const prior = copy.get(id) ?? null;
			compare(prior, change);
			if (next === undefined) continue;
			if (next) {
				if (
					!prior &&
					Array.from(copy.values()).some((row) => row.summary.address === next.summary.address)
				)
					throw new Error('conflict');
				copy.set(id, structuredClone(next));
			} else if (prior) {
				removed.push(prior);
				copy.delete(id);
			}
		}
		this.#rows.clear();
		for (const [id, pair] of copy) this.#rows.set(id, pair);
		return Promise.resolve(removed);
	}
}
