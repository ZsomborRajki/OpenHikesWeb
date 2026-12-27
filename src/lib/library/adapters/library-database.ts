import { mapMigration } from './map-index.ts';
import {
	type Records,
	checked,
	split,
	validSummary,
	validHike,
	withSurfaceRuns,
	upgradedSummary
} from '../records.ts';

export const databaseName = 'openhikes-library';
const legacy = ['summaries', 'details', 'settings'];

const stores = [...legacy, 'withdrawals'];
function checkAddress(store: IDBObjectStore) {
	if (!store.indexNames.contains('address')) throw new Error('unreadable');
	const index = store.index('address');
	if (!index.unique || index.keyPath !== 'address' || index.multiEntry)
		throw new Error('unreadable');
}

function checkStores(transaction: IDBTransaction, names: string[], indexed = true) {
	if (transaction.db.objectStoreNames.length !== names.length) throw new Error('unreadable');
	for (const name of names) {
		if (!transaction.db.objectStoreNames.contains(name)) throw new Error('unreadable');

		const store = transaction.objectStore(name);
		const hasAddress = indexed && name === 'summaries';
		if (
			store.keyPath !== 'id' ||
			store.autoIncrement ||
			store.indexNames.length !== (hasAddress ? 1 : 0)
		)
			throw new Error('unreadable');
		if (hasAddress) checkAddress(store);
	}
}

function upgradePairs(tx: IDBTransaction, version: number) {
	const indexed = version >= 3;
	checkStores(tx, version === 6 ? stores : legacy, indexed);
	const summaries = tx.objectStore('summaries');
	const details = tx.objectStore('details');
	if (!indexed) summaries.createIndex('address', 'address', { unique: true });
	const maps = version >= 5 ? mapMigration(tx) : undefined;
	const count = details.count();
	let seen = 0;
	const request = summaries.openCursor();
	request.onsuccess = () => {
		const cursor = request.result;
		if (!cursor) {
			if (count.result !== seen) tx.abort();
			else maps?.finish();
			return;
		}
		const pair = details.get(cursor.key);
		pair.onsuccess = () => {
			try {
				// Earlier private builds of both v5 and v6 predate the outing projection.
				const stored: unknown = cursor.value;
				if (version >= 5 && validSummary(stored)) {
					const records = checked(stored, pair.result);
					if (records && records.summary !== stored) cursor.update(records.summary);
				} else
					cursor.update(upgradedSummary(stored, pair.result, indexed ? null : crypto.randomUUID()));
				maps?.visit(pair.result as Records['detail']);
				seen++;
				cursor.continue();
			} catch {
				tx.abort();
			}
		};
	};
}

// Every cursor step and the final removal of v1 are in the upgrade
// transaction. Any bad row or failed write rolls back the whole upgrade.
function upgrade(transaction: IDBTransaction, version: number) {
	const db = transaction.db;
	if (version >= 2) {
		upgradePairs(transaction, version);
		return;
	}
	if (version === 1) checkStores(transaction, ['hikes']);
	for (const store of legacy) db.createObjectStore(store, { keyPath: 'id' });
	transaction.objectStore('summaries').createIndex('address', 'address', { unique: true });
	if (version === 0) return;
	const request = transaction.objectStore('hikes').openCursor();
	request.onsuccess = () => {
		const cursor = request.result;
		if (!cursor) {
			db.deleteObjectStore('hikes');
			return;
		}
		try {
			const value = withSurfaceRuns(cursor.value);
			if (!validHike(value)) throw new Error('unreadable');
			const { summary, detail } = split(value, crypto.randomUUID(), crypto.randomUUID());
			if (!validSummary(summary)) throw new Error('unreadable');
			transaction.objectStore('summaries').add(summary);
			transaction.objectStore('details').add(detail);
			cursor.continue();
		} catch {
			transaction.abort();
		}
	};
}

function open(factory: IDBFactory): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = factory.open(databaseName, 7);
		let blocked = false;
		let failure: unknown;
		request.onblocked = () => {
			blocked = true;
			reject(new Error('blocked'));
		};
		request.onupgradeneeded = (event) => {
			const transaction = request.transaction;
			if (!transaction) return;
			transaction.onerror = (event) => {
				failure ??= (event.target as IDBRequest).error;
			};
			try {
				if (blocked) transaction.abort();
				else {
					upgrade(transaction, event.oldVersion);
					if (event.oldVersion < 6)
						transaction.db.createObjectStore('withdrawals', { keyPath: 'id' });
				}
			} catch (error) {
				failure = error;
				transaction.abort();
			}
		};
		request.onerror = () =>
			reject(
				failure instanceof Error
					? failure
					: request.error?.name === 'AbortError'
						? new Error('unreadable')
						: (request.error ?? new Error('unavailable'))
			);
		request.onsuccess = () => {
			const db = request.result;
			if (blocked) {
				db.close();
				return;
			}
			db.onversionchange = () => db.close();
			resolve(db);
		};
	});
}

// Never keep a connection between operations. An upgrade waits only for
// work already underway, even if the hiker leaves this tab open.
export async function transact<T>(
	factory: IDBFactory,
	mode: IDBTransactionMode,
	run: (tx: IDBTransaction) => Promise<T>,
	durability: IDBTransactionDurability = 'default'
): Promise<T> {
	const db = await open(factory);
	try {
		if (!stores.every((name) => db.objectStoreNames.contains(name))) throw new Error('unreadable');
		const tx = db.transaction(stores, mode, { durability });
		const done = new Promise<Error | null>((resolve) => {
			tx.oncomplete = () => resolve(null);
			tx.onabort = () => resolve(tx.error ?? new Error('unavailable'));
		});
		let value: T;
		try {
			checkStores(tx, stores);
			value = await run(tx);
		} catch (error) {
			// An earlier queued write can abort the transaction and cancel a
			// later read. Prefer the backend cause over that read's AbortError.
			try {
				tx.abort();
			} catch {
				/* Already aborting. */
			}
			await done;
			throw tx.error ?? error;
		}
		const failure = await done;
		if (failure) throw failure;
		return value;
	} finally {
		db.close();
	}
}

export function readRequest(request: IDBRequest): Promise<unknown> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error ?? new Error('unavailable'));
	});
}
