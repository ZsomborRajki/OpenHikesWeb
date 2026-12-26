import * as z from 'zod/mini';
import { linkIdOf } from '#lib/hikes/link-id.ts';
import { isLinkId } from '#lib/hikes/share-document.ts';
import { readRequest } from './library-database.ts';

const record = z.strictObject({
	id: z.string().check(z.refine(isLinkId)),
	owner: z.string().check(z.minLength(1)),
	key: z.string().check(z.regex(/^[0-9a-f]{64}$/)),
	digest: z.optional(z.string().check(z.regex(/^[0-9a-f]{64}$/))),
	state: z.enum(['pending', 'published', 'stopping', 'restored'])
});
export type LinkRecord = z.infer<typeof record>;

export function idFor(key: string) {
	return linkIdOf(key, (bytes) => crypto.subtle.digest('SHA-256', bytes));
}

export async function verifyKeys(records: readonly LinkRecord[]) {
	for (const row of records) if ((await idFor(row.key)) !== row.id) throw new Error('unreadable');
}

export function recordsOf(value: unknown) {
	const result = z.safeParse(z.array(record), value);
	if (!result.success || new Set(result.data.map((row) => row.id)).size !== result.data.length)
		throw new Error('unreadable');
	return result.data;
}

// A separate receipt means a lost key cannot masquerade as an unshared hike.
export async function allLinks(tx: IDBTransaction) {
	const records = recordsOf(await readRequest(tx.objectStore('withdrawals').getAll()));
	const receipts = await readRequest(tx.objectStore('settings').getAllKeys());
	if (!Array.isArray(receipts)) throw new Error('unreadable');
	const expected = new Set(receipts.filter((x) => typeof x === 'string' && x.startsWith('link/')));
	for (const row of records) if (!expected.delete(receipt(row))) throw new Error('unreadable');
	if (expected.size) throw new Error('unreadable');
	return records;
}

function receipt(row: LinkRecord) {
	return 'link/' + row.id + '/' + row.owner;
}
export function insert(tx: IDBTransaction, row: LinkRecord) {
	tx.objectStore('withdrawals').add(row);
	tx.objectStore('settings').add({ id: receipt(row) });
}
export function forget(tx: IDBTransaction, row: LinkRecord) {
	tx.objectStore('withdrawals').delete(row.id);
	tx.objectStore('settings').delete(receipt(row));
}

// A protected part may be the first of several needed to recover lost
// keys. Check only its link IDs here. allLinks still guards every write
// to the server and every deletion until all receipts have keys.
export async function mergeKeys(tx: IDBTransaction, keys: LinkRecord[]) {
	const stored = tx.objectStore('withdrawals');
	const receipts = tx.objectStore('settings');
	const ids = new Map(keys.map((row) => [row.id, receipt(row)]));
	const names = await readRequest(receipts.getAllKeys());
	if (!Array.isArray(names)) throw new Error('unreadable');
	for (const name of names) {
		if (typeof name !== 'string' || !name.startsWith('link/')) continue;
		const expected = ids.get(name.split('/', 2)[1] ?? '');
		if (expected !== undefined && expected !== name) throw new Error('conflict');
	}
	for (const row of keys) {
		const current = await readRequest(stored.get(row.id));
		if (current === undefined) stored.add({ ...row, state: 'restored' });
		else {
			const known = record.parse(current);
			if (known.owner !== row.owner || known.key !== row.key) throw new Error('conflict');
		}
		receipts.put({ id: receipt(row) });
	}
}
