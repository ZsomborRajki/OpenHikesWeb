import { documentDigest } from '#lib/hikes/link-id.ts';
import * as z from 'zod/mini';
import type { Version } from '../hike-library.ts';
import type { Published } from '../sharing.ts';
import { allLinks, forget, idFor, insert, verifyKeys, type LinkRecord } from './link-records.ts';
import { readRequest, transact } from './library-database.ts';
import { validSummary } from '../records.ts';
import { outcome } from './library-store.ts';

type Send = (url: string, init: RequestInit) => Promise<Response>;

async function check(tx: IDBTransaction, rows: readonly Version[]) {
	for (const { id, revision } of rows) {
		const current = await readRequest(tx.objectStore('summaries').get(id));
		if (!validSummary(current) || current.revision !== revision) throw new Error('conflict');
	}
}

async function send(request: Send, row: LinkRecord, body?: string) {
	try {
		const response = await request('/api/hikes/' + row.id, {
			mode: 'same-origin',
			credentials: 'omit',
			redirect: 'error',
			referrerPolicy: 'no-referrer',
			cache: 'no-store',
			signal: AbortSignal.timeout(30000),
			headers: { authorization: 'Bearer ' + row.key, 'content-type': 'application/json' },
			...(body === undefined ? { method: 'DELETE' } : { method: 'PUT', body })
		});
		return response.status;
	} catch {
		return 0;
	}
}

const ownerStatus = z.strictObject({
	linkId: z.string(),
	digest: z.nullable(z.string().check(z.regex(/^[0-9a-f]{64}$/)))
});
function hex(bytes: Uint8Array) {
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function candidate(tx: IDBTransaction, version: Version, row: LinkRecord) {
	await check(tx, [version]);
	const previous = (await allLinks(tx)).filter((link) => link.owner === row.owner);
	if (previous.some((link) => link.state === 'pending' || link.state === 'stopping'))
		throw new Error('withdrawal');
	const existing = previous.find(
		(link) => link.state === 'published' && link.digest === row.digest
	);
	if (!existing) insert(tx, row);
	return existing;
}

export class ShareLinks {
	constructor(
		private readonly factory: () => IDBFactory,
		private readonly send: Send,
		private readonly notify: () => void
	) {}
	links(owner: string) {
		return outcome(async () => {
			const rows = await transact(this.factory(), 'readonly', allLinks);
			const selected = rows.filter((row) => row.owner === owner);
			await verifyKeys(selected);
			return selected.map(({ id, state }): Published => ({ id, state }));
		});
	}
	confirm(version: Version, id: string) {
		return outcome(async () => {
			const row = await transact(this.factory(), 'readonly', async (tx) => {
				await check(tx, [version]);
				return (await allLinks(tx)).find((item) => item.id === id && item.owner === version.id);
			});
			if (row?.state !== 'published') throw new Error('conflict');
			return this.#confirm(row, version);
		});
	}
	// Only the owner status can confirm a link while public responses are cached.
	async #confirm(row: LinkRecord, version: Version) {
		await verifyKeys([row]);
		const response = await this.send('/api/hikes/' + row.id + '/status', {
			headers: { authorization: 'Bearer ' + row.key },
			method: 'GET',
			mode: 'same-origin',
			credentials: 'omit',
			redirect: 'error',
			referrerPolicy: 'no-referrer',
			cache: 'no-store',
			signal: AbortSignal.timeout(30000)
		});
		if (response.status !== 200) throw new Error('unavailable');
		const status = ownerStatus.parse(await response.json());
		if (status.linkId !== row.id) throw new Error('unavailable');
		const matches = status.digest === row.digest;
		await transact(this.factory(), 'readwrite', async (tx) => {
			await check(tx, [version]);
			const current = (await allLinks(tx)).find((item) => item.id === row.id);
			if (
				current?.state !== 'published' ||
				current.owner !== row.owner ||
				current.digest !== row.digest
			)
				throw new Error('conflict');
			if (!matches) tx.objectStore('withdrawals').put({ ...row, state: 'stopping' });
		});
		if (!matches) {
			this.notify();
			throw new Error('withdrawal');
		}
		return row.id;
	}
	publish(version: Version, body: string) {
		return outcome(async () => {
			const digest = await documentDigest(body, (bytes) => crypto.subtle.digest('SHA-256', bytes));
			const key = hex(crypto.getRandomValues(new Uint8Array(32)));
			const row: LinkRecord = {
				id: await idFor(key),
				key,
				owner: version.id,
				state: 'pending',
				digest
			};
			// Do not hand a key to fetch before requesting a durable commit.
			const existing = await transact(
				this.factory(),
				'readwrite',
				(tx) => candidate(tx, version, row),
				'strict'
			);
			if (existing) return this.#confirm(existing, version);
			this.notify();
			const status = await send(this.send, row, body);
			if (status !== 201 && status !== 200) throw new Error('withdrawal');
			await transact(this.factory(), 'readwrite', async (tx) => {
				// Stop or Delete may have committed while PUT was underway.
				const pending = (await allLinks(tx)).find((item) => item.id === row.id);
				if (pending?.state !== 'pending') throw new Error('conflict');
				tx.objectStore('withdrawals').put({ ...row, state: 'published' });
			});
			this.notify();
			return row.id;
		});
	}
	stop(owner: string, id: string) {
		return outcome(() => this.withdraw(new Set([owner]), [], id));
	}
	async withdraw(owners: Set<string>, versions: readonly Version[], id?: string) {
		const targets = await transact(this.factory(), 'readwrite', async (tx) => {
			const selected = (await allLinks(tx)).filter(
				(row) => owners.has(row.owner) && (id === undefined || row.id === id)
			);
			if (id !== undefined && !selected.length) throw new Error('conflict');
			if (!selected.length) return [];
			await check(tx, versions);
			for (const row of selected) tx.objectStore('withdrawals').put({ ...row, state: 'stopping' });
			return selected;
		});
		if (!targets.length) return;
		this.notify();
		await verifyKeys(targets);
		for (const row of targets) {
			if ((await send(this.send, row)) !== 204) throw new Error('withdrawal');
			await transact(this.factory(), 'readwrite', async (tx) => {
				const current = (await allLinks(tx)).find((item) => item.id === row.id);
				if (current?.state === 'stopping' && current.owner === row.owner) forget(tx, row);
			});
			this.notify();
		}
	}
}
