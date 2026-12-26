import type { Catalog } from '#lib/general/catalog.ts';
import { checkJson, recordJson, smallJson } from './json.ts';
import * as z from 'zod/mini';
import { gpxDocument } from '#lib/hikes/gpx/gpx-writer.ts';
import { ZipWriter } from '../gpx-archive.ts';
import type {
	HikeLibrary,
	LinkSnapshot,
	Problem,
	Removed,
	Result,
	Version
} from '../hike-library.ts';
import { validHike } from '../records.ts';
import { androidHikes } from './android.ts';
import {
	entries,
	fits,
	maxBytes,
	maxEntry,
	maxHikes,
	requireValid,
	type Zip,
	type Unpack
} from './zip.ts';

const partSchema = z.strictObject({
	set: z.uuidv4(),
	number: z.int().check(z.positive()),
	first: z.int().check(z.positive()),
	total: z.int().check(z.positive())
});
export type Part = z.infer<typeof partSchema>;
type Selection = null | readonly Version[] | { previous: Part; remaining: readonly Version[] };
export type TransferInput = Blob | Selection;
export type BackupResult =
	| { status: 'download'; contents: Blob; count: number; remaining?: Version[]; part?: Part }
	| {
			status: 'restored';
			added: number;
			kept: string[];
			moved: { title: string; previous: string; address: string }[];
			android: boolean;
			part?: Part;
	  }
	| { status: 'failed'; problem: Problem | 'damaged' | 'large' };

class StorageError extends Error {
	constructor(readonly problem: Problem) {
		super(problem);
	}
}
function value<T>(result: Result<T>) {
	if (!result.ok) throw new StorageError(result.problem);
	return result.value;
}

const format = 'openhikes-web';
const manifest = z.strictObject({
	format: z.literal(format),
	version: z.literal(1),
	hikeCount: z.int()
});
const multipart = z.strictObject({
	format: z.literal(format),
	version: z.literal(2),
	hikeCount: z.int(),
	part: partSchema
});
const protectedManifest = z.strictObject({
	format: z.literal(format),
	version: z.literal(3),
	hikeCount: z.int(),
	part: z.optional(partSchema)
});
const keyPath = 'withdrawals.bin';
const androidManifest = z.strictObject({
	format: z.literal('openhikes-library'),
	version: z.literal(1),
	hikeCount: z.int(),
	createdAtEpochMillis: z.int()
});
const rowSchema = z.strictObject({
	address: z.uuidv4(),
	hike: z.custom<Removed['hike']>(validHike)
});

function selection(rows: readonly Version[], chosen: readonly Version[] | null) {
	if (!chosen) return rows;
	const versions = new Map(rows.map((row) => [row.id, row.revision]));
	if (chosen.some((row) => versions.get(row.id) !== row.revision))
		throw new StorageError('conflict');
	return chosen;
}

async function writeHikes(
	library: HikeLibrary,
	selected: readonly Version[],
	addresses: ReadonlyMap<string, string>,
	limit: number,
	links?: LinkSnapshot
) {
	const zip = new ZipWriter();
	let count = 0;
	for (const { id, revision } of selected) {
		if (count === maxHikes) break;
		const loaded = value(await library.load(id));
		if (loaded.revision !== revision) throw new StorageError('conflict');
		const record = JSON.stringify({ address: addresses.get(id), hike: loaded.hike });
		checkJson(record);
		const gpx = gpxDocument(loaded.hike);
		// Reserve the manifest and both ZIP headers. A single hike may
		// exceed the preferred part size, but never split its two files.
		const bytes = new Blob([record, gpx]).size;
		const keyBytes = links?.bytes(count + 1) ?? 0;
		const keyMember = keyBytes ? keyBytes + 76 + 2 * keyPath.length : 0;
		if (count && (keyBytes > maxEntry || zip.bytes + bytes + 512 + keyMember > limit)) break;
		const base = 'hikes/' + String(++count);
		fits(zip.add(base + '.json', record) <= maxEntry);
		fits(zip.add(base + '.gpx', gpx) <= maxEntry);
	}
	return { zip, count };
}

async function addKeys(
	links: LinkSnapshot | undefined,
	zip: ZipWriter,
	count: number,
	passphrase: string
) {
	if (!links) return false;
	const bytes = value(await links.seal(count, passphrase));
	if (!bytes) return false;
	fits(zip.add(keyPath, bytes) <= maxEntry);
	return true;
}
async function linkSnapshot(library: HikeLibrary, selected: readonly Version[]) {
	if (library.linkSnapshot)
		return value(await library.linkSnapshot(selected.slice(0, maxHikes).map((r) => r.id)));
}
function backupVersion(keys: boolean, part?: Part) {
	if (keys) return 3;
	return part ? 2 : 1;
}
async function snapshot(
	library: HikeLibrary,
	chosen: Selection,
	newId: () => string,
	options: { limit: number; passphrase: string }
): Promise<BackupResult> {
	const rows = value(await library.list());
	const previous = chosen && 'previous' in chosen ? chosen.previous : null;
	const selected = selection(rows, chosen && 'remaining' in chosen ? chosen.remaining : chosen);
	const addresses = new Map(rows.map((row) => [row.id, row.address]));
	const links = await linkSnapshot(library, selected);
	const { zip, count } = await writeHikes(library, selected, addresses, options.limit, links);
	const part = previous
		? { ...previous, number: previous.number + 1, first: previous.total - selected.length + 1 }
		: count < selected.length
			? { set: newId(), number: 1, first: 1, total: selected.length }
			: undefined;
	const keys = await addKeys(links, zip, count, options.passphrase);
	zip.add(
		'library.json',
		JSON.stringify({ format, version: backupVersion(keys, part), hikeCount: count, part }),
		true
	);
	fits(zip.bytes <= maxBytes);
	const remaining = selected.slice(count).map(({ id, revision }) => ({ id, revision }));
	// A late addition or edit also invalidates the snapshot.
	const last = value(await library.list());
	if (
		last.length !== rows.length ||
		last.some((row, i) => row.revision !== rows[i]?.revision || row.id !== rows[i].id)
	)
		throw new StorageError('conflict');
	return {
		status: 'download',
		contents: zip.finish(),
		count,
		...(part ? { part } : {}),
		...(remaining.length ? { remaining } : {})
	};
}

async function webRows(zip: Zip, count: number, protectedKeys: boolean) {
	requireValid(zip.paths.length === 2 * count + (protectedKeys ? 2 : 1));
	const rows: Removed[] = [];
	for (let i = 1; i <= count; i++) {
		const path = 'hikes/' + String(i);
		const json = await zip.read(path + '.json');
		const row = rowSchema.parse(recordJson(json));
		requireValid(JSON.stringify(row) === json);
		requireValid((await zip.read(path + '.gpx')) === gpxDocument(row.hike));
		rows.push(row);
	}
	return rows;
}

async function readBackup(
	file: Blob,
	unpack: Unpack,
	newId: () => string,
	passphrase: string,
	text?: Catalog
) {
	const zip = await entries(file, unpack);
	requireValid(zip.paths[0] === 'library.json');
	const header = z
		.union([manifest, multipart, protectedManifest, androidManifest])
		.parse(smallJson(await zip.read('library.json')));
	const { hikeCount } = header;
	requireValid(hikeCount >= 0);
	fits(hikeCount <= maxHikes);
	const android = header.format !== format;
	const part = header.version !== 1 ? header.part : undefined;
	if (part) checkPart(part, hikeCount);
	const rows = android
		? (await androidHikes(zip, hikeCount, text)).map((hike) => ({ address: newId(), hike }))
		: await webRows(zip, hikeCount, header.version === 3);
	requireValid(new Set(rows.map((row) => row.address)).size === rows.length);
	requireValid(new Set(rows.map((row) => row.hike.id)).size === rows.length);
	requireValid(rows.every(({ hike }) => validHike(hike)));
	const links =
		header.version === 3
			? { bytes: await zip.take(keyPath), passphrase, owners: rows.map((row) => row.hike.id) }
			: undefined;
	requireValid(!links || rows.length > 0);
	return { rows, android, part, links };
}

function checkPart({ number, first, total }: Part, count: number) {
	requireValid(count > 0 && count < total && first + count - 1 <= total);
	requireValid(
		number <= first && (number === 1) === (first === 1) && first - 1 <= (number - 1) * maxHikes
	);
}

async function restore(
	library: HikeLibrary,
	read: () => ReturnType<typeof readBackup>,
	newId: () => string
): Promise<BackupResult> {
	// Observe identities before opening the ZIP. A deletion during validation
	// must cause a conflict rather than silently bringing back a deleted hike.
	const rows = value(await library.list());
	const local = new Map(rows.map((row) => [row.id, row]));
	const occupied = new Map(rows.map((row) => [row.address, row]));
	const backup = await read();
	const reserved = new Set([...occupied.keys(), ...backup.rows.map((row) => row.address)]);
	const moved: { title: string; previous: string; address: string }[] = [];
	const add: Removed[] = [];
	const keep: Version[] = [];
	const kept: string[] = [];
	for (const row of backup.rows) {
		const current = local.get(row.hike.id);
		const owner = occupied.get(row.address);
		if (!current && owner) {
			const address = freshAddress(newId, reserved);
			keep.push(owner);
			add.push({ hike: row.hike, address });
			moved.push({ title: row.hike.title, previous: row.address, address });
		} else if (!current) add.push(row);
		else {
			// Never overwrite a renamed or edited local copy with older data.
			if (!backup.android && current.address !== row.address)
				moved.push({ title: current.title, previous: row.address, address: current.address });
			keep.push(current);
			kept.push(row.hike.title);
		}
	}
	requireValid(!backup.links || !!library.linkSnapshot);
	if (backup.rows.length) value(await library.restore(add, keep, backup.links));
	return {
		status: 'restored',
		added: add.length,
		kept,
		moved,
		android: backup.android,
		...(backup.part ? { part: backup.part } : {})
	};
}

function freshAddress(newId: () => string, reserved: Set<string>) {
	for (let attempt = 0; attempt < 16; attempt++) {
		const address = newId();
		if (reserved.has(address)) continue;
		reserved.add(address);
		return address;
	}
	throw new StorageError('conflict');
}

export async function transfer(
	library: HikeLibrary,
	file: TransferInput,
	unpack: Unpack,
	newId: () => string,
	options: { limit?: number; passphrase?: string; text?: Catalog } = {}
): Promise<BackupResult> {
	try {
		const passphrase = options.passphrase ?? '';
		return file instanceof Blob
			? await restore(
					library,
					() => readBackup(file, unpack, newId, passphrase, options.text),
					newId
				)
			: await snapshot(library, file, newId, {
					limit: options.limit ?? maxBytes,
					passphrase
				});
	} catch (error) {
		if (error instanceof StorageError) return { status: 'failed', problem: error.problem };
		if (error instanceof Error && error.message === 'large')
			return { status: 'failed', problem: 'large' };
		return { status: 'failed', problem: file instanceof Blob ? 'damaged' : 'unavailable' };
	}
}
