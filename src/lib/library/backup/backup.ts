import { checkJson, recordJson, smallJson } from './json.ts';
import * as z from 'zod/mini';
import { gpxDocument } from '#lib/hikes/gpx/gpx-writer.ts';
import { ZipWriter } from '../gpx-archive.ts';
import type { HikeLibrary, Problem, Removed, Result, Version } from '../hike-library.ts';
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

export type BackupResult =
	| { status: 'download'; contents: Blob; count: number }
	| { status: 'restored'; added: number; kept: string[]; android: boolean }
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

async function snapshot(library: HikeLibrary): Promise<BackupResult> {
	const rows = value(await library.list());
	fits(rows.length <= maxHikes);
	const zip = new ZipWriter();
	function add(path: string, text: string) {
		fits(zip.add(path, text) <= maxEntry && zip.bytes <= maxBytes);
	}
	add('library.json', JSON.stringify({ format, version: 1, hikeCount: rows.length }));
	for (const [i, { id, address, revision }] of rows.entries()) {
		const loaded = value(await library.load(id));
		if (loaded.revision !== revision) throw new StorageError('conflict');
		const base = 'hikes/' + String(i + 1);
		const record = JSON.stringify({ address, hike: loaded.hike });
		checkJson(record);
		add(base + '.json', record);
		add(base + '.gpx', gpxDocument(loaded.hike));
	}
	// A late addition or edit also invalidates the snapshot.
	const last = value(await library.list());
	if (
		last.length !== rows.length ||
		last.some((row, i) => row.revision !== rows[i]?.revision || row.id !== rows[i].id)
	)
		throw new StorageError('conflict');
	return { status: 'download', contents: zip.finish(), count: rows.length };
}

async function webRows(zip: Zip, count: number) {
	requireValid(zip.paths.length === 2 * count + 1);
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

async function readBackup(file: Blob, unpack: Unpack, newId: () => string) {
	const zip = await entries(file, unpack);
	requireValid(zip.paths[0] === 'library.json');
	const header = z
		.union([manifest, androidManifest])
		.parse(smallJson(await zip.read('library.json')));
	const { hikeCount } = header;
	requireValid(hikeCount >= 0);
	fits(hikeCount <= maxHikes);
	const android = header.format !== format;
	const rows = android
		? (await androidHikes(zip, hikeCount)).map((hike) => ({ address: newId(), hike }))
		: await webRows(zip, hikeCount);
	requireValid(new Set(rows.map((row) => row.address)).size === rows.length);
	requireValid(new Set(rows.map((row) => row.hike.id)).size === rows.length);
	requireValid(rows.every(({ hike }) => validHike(hike)));
	return { rows, android };
}

async function restore(
	library: HikeLibrary,
	read: () => ReturnType<typeof readBackup>
): Promise<BackupResult> {
	// Observe identities before opening the ZIP. A deletion during validation
	// must cause a conflict rather than silently bringing back a deleted hike.
	const local = new Map(
		value(await library.list()).map(({ id, revision }) => [id, { id, revision }])
	);
	const backup = await read();
	const add: Removed[] = [];
	const keep: Version[] = [];
	const kept: string[] = [];
	for (const row of backup.rows) {
		const current = local.get(row.hike.id);
		if (!current) add.push(row);
		else {
			// Never overwrite a renamed or edited local copy with older data.
			keep.push(current);
			kept.push(row.hike.title);
		}
	}
	if (backup.rows.length) value(await library.restore(add, keep));
	return { status: 'restored', added: add.length, kept, android: backup.android };
}

export async function transfer(
	library: HikeLibrary,
	file: Blob | null,
	unpack: Unpack,
	newId: () => string
): Promise<BackupResult> {
	try {
		return file
			? await restore(library, () => readBackup(file, unpack, newId))
			: await snapshot(library);
	} catch (error) {
		if (error instanceof StorageError) return { status: 'failed', problem: error.problem };
		if (error instanceof Error && error.message === 'large')
			return { status: 'failed', problem: 'large' };
		return { status: 'failed', problem: file ? 'damaged' : 'unavailable' };
	}
}
