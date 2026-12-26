import { forgetMaps } from './map-store.ts';
import { ShareLinks } from './share-links.ts';
import { allLinks, mergeKeys, type LinkRecord } from './link-records.ts';
import { snapshot, unlock } from './protected-links.ts';
import type { Summary, ProtectedLinks } from '../hike-library.ts';
import { checked, validSummary, type Records } from '../records.ts';
import { databaseName, readRequest, transact } from './library-database.ts';
import { outcome, compare, type Change, LibraryStore } from './library-store.ts';

async function readPair(tx: IDBTransaction, id: string) {
	const [summary, detail] = await Promise.all(
		['summaries', 'details'].map((name) => readRequest(tx.objectStore(name).get(id)))
	);
	return checked(summary, detail);
}

function newLine(current: Records, next: Records | null) {
	if (!next) return true;
	const route = next.detail.route;
	return (
		current.detail.route.length !== route.length ||
		current.detail.route.some((point, i) => {
			const other = route[i];
			return (
				point.latitude !== other?.latitude ||
				point.longitude !== other.longitude ||
				!!point.startsSegment !== !!other.startsSegment
			);
		})
	);
}

async function checkLinks(tx: IDBTransaction, changes: Change[], keys: LinkRecord[]) {
	const deleting = new Set(changes.filter((c) => c.next === null).map((c) => c.id));
	if (deleting.size && (await allLinks(tx)).some((row) => deleting.has(row.owner)))
		throw new Error('withdrawal');
	if (keys.length) {
		const owners = new Set(changes.map((c) => c.id));
		if (keys.some((row) => !owners.has(row.owner))) throw new Error('conflict');
		await mergeKeys(tx, keys);
	}
}
async function change(tx: IDBTransaction, changes: Change[], keys: LinkRecord[]) {
	await checkLinks(tx, changes, keys);
	const summaries = tx.objectStore('summaries');
	const details = tx.objectStore('details');
	const removed: Records[] = [];
	const release = new Set<string>();
	for (const change of changes) {
		const { id, next } = change;
		const current = await readPair(tx, id);
		compare(current, change);
		if (next === undefined) continue;
		if (current && newLine(current, next)) release.add(id);
		if (next) {
			summaries.put(next.summary);
			details.put(next.detail);
		} else if (current) {
			removed.push(current);
			summaries.delete(id);
			details.delete(id);
		}
	}
	await forgetMaps(tx, release);
	const settings = tx.objectStore('settings');
	const firstSave =
		changes.some(({ next }) => !!next) &&
		(await readRequest(settings.get('persistence'))) === undefined;
	if (firstSave) settings.add({ id: 'persistence' });
	return { firstSave, removed };
}

export class IndexedDBHikeLibrary extends LibraryStore {
	readonly sharing;
	linkSnapshot(ids: readonly string[]) {
		return outcome(async () => snapshot(await transact(this.factory(), 'readonly', allLinks), ids));
	}
	#channel: BroadcastChannel | undefined;
	constructor(
		private readonly factory = () => indexedDB,
		private readonly persist = () => navigator.storage.persist(),
		private readonly after = (id: string) => IDBKeyRange.lowerBound(id, true),
		send: (url: string, init: RequestInit) => Promise<Response> = (url, init) => fetch(url, init)
	) {
		super();
		const links = new ShareLinks(factory, send, () => this.changed());
		this.sharing = links;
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
	protected async write(changes: Change[], links?: ProtectedLinks) {
		const deleting = changes.flatMap(({ id, next, revision }) =>
			next === null && revision !== null ? [{ id, revision }] : []
		);
		if (deleting.length)
			await this.sharing.withdraw(new Set(deleting.map((row) => row.id)), deleting);
		const keys = links ? await unlock(links) : [];
		const { firstSave, removed } = await transact(this.factory(), 'readwrite', (tx) =>
			change(tx, changes, keys)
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
