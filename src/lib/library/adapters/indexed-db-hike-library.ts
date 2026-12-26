import type { Summary } from '../hike-library.ts';
import { checked, validSummary, type Records } from '../records.ts';
import { databaseName, readRequest, transact } from './library-database.ts';
import { LibraryStore } from './library-store.ts';

async function readPair(tx: IDBTransaction, id: string) {
	const [summary, detail] = await Promise.all(
		['summaries', 'details'].map((name) => readRequest(tx.objectStore(name).get(id)))
	);
	return checked(summary, detail);
}

async function change(
	tx: IDBTransaction,
	id: string,
	revision: string | null,
	next: Records | null
) {
	const current = await readPair(tx, id);
	if ((current?.summary.revision ?? null) !== revision) throw new Error('conflict');
	const summaries = tx.objectStore('summaries');
	const details = tx.objectStore('details');
	if (!next) {
		summaries.delete(id);
		details.delete(id);
		return false;
	}
	summaries.put(next.summary);
	details.put(next.detail);
	const settings = tx.objectStore('settings');
	if ((await readRequest(settings.get('persistence'))) !== undefined) return false;
	settings.add({ id: 'persistence' });
	return true;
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
				this.#channel.onmessage = () => super.changed();
			} catch {
				/* Cross-tab notification is best effort. */
			}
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
	protected read(id: string) {
		return transact(this.factory(), 'readonly', (tx) => readPair(tx, id));
	}
	protected async write(id: string, revision: string | null, next: Records | null) {
		const firstSave = await transact(this.factory(), 'readwrite', (tx) =>
			change(tx, id, revision, next)
		);
		if (firstSave) {
			// An unavailable or denied grant cannot undo a committed save.
			try {
				void this.persist().catch(() => undefined);
			} catch {
				return;
			}
		}
	}
}
