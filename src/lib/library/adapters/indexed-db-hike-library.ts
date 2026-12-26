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
		private readonly persist = () => navigator.storage.persist()
	) {
		super();
	}

	override subscribe(changed: () => void) {
		const off = super.subscribe(changed);
		if (!this.#channel) {
			this.#channel = new BroadcastChannel(databaseName);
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
		const channel = this.#channel ?? new BroadcastChannel(databaseName);
		channel.postMessage(null);
		if (!this.#channel) channel.close();
	}
	protected revision() {
		return crypto.randomUUID();
	}
	protected summaries() {
		return transact(this.factory(), 'readonly', async (tx) => {
			const [rows, keys] = await Promise.all([
				readRequest(tx.objectStore('summaries').getAll()),
				readRequest(tx.objectStore('details').getAllKeys())
			]);
			if (!Array.isArray(rows) || !rows.every(validSummary)) throw new Error('unreadable');
			if (
				!Array.isArray(keys) ||
				rows.length !== keys.length ||
				rows.some((row, index) => row.id !== keys[index])
			)
				throw new Error('unreadable');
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
				await this.persist();
			} catch {
				return;
			}
		}
	}
}
