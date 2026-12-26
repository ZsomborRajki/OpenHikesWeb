// Web backup v3. Only this entry is encrypted. The authenticated plaintext
// binds each key to its link and stable hike id, never a row number or title.
import { recordJson } from '../backup/json.ts';
import { outcome } from './library-store.ts';
import type { LinkSnapshot, ProtectedLinks } from '../hike-library.ts';
import { recordsOf, verifyKeys, type LinkRecord } from './link-records.ts';

const utf8 = new TextEncoder();
function context(owners: readonly string[]) {
	return utf8.encode('openhikes-web/v3/withdrawals/' + JSON.stringify(owners));
}
async function keyFor(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
	if (Array.from(passphrase.trim()).length < 12) throw new Error('passphrase');
	const base = await crypto.subtle.importKey('raw', utf8.encode(passphrase), 'PBKDF2', false, [
		'deriveKey'
	]);
	return crypto.subtle.deriveKey(
		{ name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt },
		base,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	);
}

async function seal(rows: LinkRecord[], passphrase: string, owners: readonly string[]) {
	if (!rows.length) return null;
	await verifyKeys(rows);
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const key = await keyFor(passphrase, salt);
	const data = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv, additionalData: context(owners) },
		key,
		utf8.encode(JSON.stringify(rows))
	);
	const bytes = new Uint8Array(28 + data.byteLength);
	bytes.set(salt);
	bytes.set(iv, 16);
	bytes.set(new Uint8Array(data), 28);
	return bytes;
}

export async function unlock({ bytes, passphrase, owners }: ProtectedLinks) {
	const key = await keyFor(passphrase, bytes.slice(0, 16));
	const data = await crypto.subtle
		.decrypt(
			{ name: 'AES-GCM', iv: bytes.slice(16, 28), additionalData: context(owners) },
			key,
			bytes.slice(28)
		)
		.catch(() => {
			throw new Error('passphrase');
		});
	const records = recordsOf(recordJson(new TextDecoder().decode(data)));
	const ids = new Set(owners);
	if (!records.length || records.some((row) => !ids.has(row.owner))) throw new Error('invalid');
	await verifyKeys(records);
	return records;
}

// Size and seal one consistent snapshot. Each record costs its JSON
// plus a comma. The brackets replace the trailing comma with two bytes.
export function snapshot(rows: LinkRecord[], owners: readonly string[]): LinkSnapshot {
	const costs = new Map<string, number>();
	for (const row of rows)
		costs.set(row.owner, (costs.get(row.owner) ?? 0) + utf8.encode(JSON.stringify(row)).length + 1);
	let total = 0;
	const sizes = owners.map((id) => {
		total += costs.get(id) ?? 0;
		// Salt, IV, authentication tag and one net bracket.
		return total ? total + 16 + 12 + 16 + 1 : 0;
	});
	return {
		bytes: (count) => sizes[count - 1] ?? 0,
		seal(count, passphrase) {
			const ids = owners.slice(0, count);
			const selected = new Set(ids);
			return outcome(() =>
				seal(
					rows.filter((r) => selected.has(r.owner)),
					passphrase,
					ids
				)
			);
		}
	};
}
