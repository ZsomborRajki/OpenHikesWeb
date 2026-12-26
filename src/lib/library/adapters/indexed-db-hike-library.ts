import type { Summary } from '../hike-library.ts';
import { checked, validSummary, type Records } from '../records.ts';
import { databaseName, readRequest, transact } from './library-database.ts';
import { compare, type Change, LibraryStore } from './library-store.ts';

async function readPair(tx: IDBTransaction, id: string) {
	const [summary, detail] = await Promise.all(
		['summaries', 'details'].map((name) => readRequest(tx.objectStore(name).get(id)))
	);
	return checked(summary, detail);
}

async function change(tx: IDBTransaction, changes: Change[]) {
	const summaries = tx.objectStore('summaries');
	const details = tx.objectStore('details');
	const removed: Records[] = [];
	for (const change of changes) {
		const { id, next } = change;
		const current = await readPair(tx, id);
		compare(current, change);
		if (next === undefined) continue;
		if (next) {
			summaries.put(next.summary);
			details.put(next.detail);
		} else if (current) {
			removed.push(current);
			summaries.delete(id);
			details.delete(id);
		}
	}
	const settings = tx.objectStore('settings');
	const firstSave =
		changes.some(({ next }) => !!next) &&
		(await readRequest(settings.get('persistence'))) === undefined;
	if (firstSave) settings.add({ id: 'persistence' });
	return { firstSave, removed };
}

export class IndexedDBHikeLibrary extends LibraryStore {
	#channel: BroadcastChannel | undefined;
	constructor(
		private readonly factory = () => indexedDB,
		private readonly persist = () => navigator.storage.persist(),
		private readonly after = (id: string) => IDBKeyRange.lowerBound(id, true)
	) {
		super();
	}

	override subscribe(changed: () => void) {
		const off = super.subscribe(changed);
		if (!this.#channel) {
			try {
				this.#channel = new BroadcastChannel(databaseName);
			} catch {
				// Private browsing can deny messaging independently of storage.
				// Revision checks still protect edits when live refresh is unavailable.
				return off;
			}
			this.#channel.onmessage = () => super.changed();
		}
		return () => {
			off();
			if (this.listeners.size === 0) {
				this.#channel?.close();
				this.#channel = undefined;
			}
		};
	}
	protected override changed() {
		super.changed();
		try {
			const channel = this.#channel ?? new BroadcastChannel(databaseName);
			try {
				channel.postMessage(null);
			} finally {
				if (!this.#channel) channel.close();
			}
		} catch {
			/* Delivery is best effort after commit. */
		}
	}
	protected revision() {
		return crypto.randomUUID();
	}
	protected summaries() {
		return transact(this.factory(), 'readonly', async (tx) => {
			// Keep a single snapshot, but let the browser schedule other tasks
			// between batches of deserialization and validation.
			const keys = await readRequest(tx.objectStore('details').getAllKeys());
			if (!Array.isArray(keys)) throw new Error('unreadable');
			const store = tx.objectStore('summaries');
			const rows: Summary[] = [];
			const batch = 64;
			for (;;) {
				const last = rows.at(-1);
				const page = await readRequest(store.getAll(last ? this.after(last.id) : undefined, batch));
				if (!Array.isArray(page) || !page.every(validSummary)) throw new Error('unreadable');
				for (const row of page) {
					if (row.id !== keys[rows.length]) throw new Error('unreadable');
					rows.push(row);
				}
				if (page.length < batch) break;
			}
			if (rows.length !== keys.length) throw new Error('unreadable');
			return rows;
		});
	}
	protected read(id: string, byAddress: boolean) {
		if (byAddress)
			return transact(this.factory(), 'readonly', async (tx) => {
				const key = await readRequest(tx.objectStore('summaries').index('address').getKey(id));
				return typeof key === 'string' ? readPair(tx, key) : null;
			});

		return transact(this.factory(), 'readonly', (tx) => readPair(tx, id));
	}
	protected async write(changes: Change[]) {
		const { firstSave, removed } = await transact(this.factory(), 'readwrite', (tx) =>
			change(tx, changes)
		);
		if (firstSave) {
			// An unavailable or denied grant cannot undo a committed save.
			try {
				void this.persist().catch(() => undefined);
			} catch {
				return removed;
			}
		}
		return removed;
	}
}
