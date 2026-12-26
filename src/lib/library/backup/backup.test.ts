import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import { gpxDocument } from '#lib/hikes/gpx/gpx-writer.ts';
import { trailFacts } from '#lib/trails/curated-trail-facts.ts';
import { InMemoryHikeLibrary } from '../adapters/in-memory-hike-library.ts';
import { editedHike } from '../route-change.ts';
import { walk, value } from '../library.fixtures.ts';
import { ZipWriter } from '../gpx-archive.ts';
import { transfer } from './backup.ts';
import { entries, maxBytes } from './zip.ts';
import { inflateRawSync } from 'node:zlib';
function inflateRaw(bytes: Uint8Array, length: number) {
	return Promise.resolve(inflateRawSync(bytes, { maxOutputLength: length }));
}

const android = readFileSync(new URL('./android-v1.zip', import.meta.url));
const damaged = { status: 'failed', problem: 'damaged' };
function run(store: InMemoryHikeLibrary, file: Blob | null) {
	return transfer(store, file, inflateRaw, () => crypto.randomUUID());
}
async function snapshot(store: InMemoryHikeLibrary) {
	const result = await run(store, null);
	if (result.status !== 'download') throw new Error('Expected backup');
	return result.contents;
}
function archive(entries: readonly { path: string; text: string }[]) {
	const zip = new ZipWriter();
	for (const { path, text } of entries) zip.add(path, text);
	return { contents: zip.finish() };
}
function json(path: string, data: unknown) {
	return { path, text: JSON.stringify(data) };
}
function manifest(hikeCount = 1, version = 1) {
	return json('library.json', { format: 'openhikes-web', version, hikeCount });
}
const row = { address: crypto.randomUUID(), hike: walk() };
const pair = [
	json('hikes/1.json', row),
	{ path: 'hikes/1.gpx', text: gpxDocument(row.hike) }
] as const;
describe('Library backup', () => {
	it('round-trips an edit with both measured lines, place notes, provenance, colors and stable addresses', async () => {
		const store = new InMemoryHikeLibrary();
		const original = walk();
		const hike = editedHike(original, original.route.slice(1), {
			...original.figures,
			ascentMeters: 123
		});
		const first = value(await store.save(hike, null));
		const trail = {
			...walk('trail/9'),
			source: {
				kind: 'trail' as const,
				relationId: 9,
				facts: trailFacts(new Map([['ref', 'L9']]), original.route)
			}
		};
		const second = value(await store.save(trail, null));
		const file = await snapshot(store);
		const zip = await entries(file, inflateRaw);
		expect(await zip.read('hikes/1.gpx')).toEqual(gpxDocument(hike));
		expect(await zip.read('hikes/2.gpx')).toEqual(gpxDocument(trail));
		const restored = new InMemoryHikeLibrary();
		expect(await run(restored, file)).toMatchObject({
			status: 'restored',
			added: 2,
			android: false
		});
		expect(value(await restored.open(first.address)).hike).toEqual(hike);
		expect(value(await restored.open(second.address)).hike).toEqual(trail);
		const before = value(await restored.list());
		expect(await run(restored, file)).toMatchObject({ added: 0, kept: [hike.title, trail.title] });
		expect(value(await restored.list())).toEqual(before);
	});
	it('keeps a local rename, and refuses a concurrent edit or addition during export', async () => {
		const store = new InMemoryHikeLibrary();
		const first = value(await store.save(walk(), null));
		const stale = await snapshot(store);
		const current = value(await store.save({ ...walk(), title: 'Renamed' }, first.revision));
		expect(await run(store, stale)).toMatchObject({ status: 'restored', added: 0 });
		expect(value(await store.list())).toEqual([current]);
		const conflict = { status: 'failed', problem: 'conflict' };
		vi.spyOn(store, 'list').mockResolvedValueOnce({ ok: true, value: [first] });
		expect(await run(store, null)).toEqual(conflict);
		vi.spyOn(store, 'list').mockResolvedValueOnce({ ok: true, value: [] });
		expect(await run(store, null)).toEqual(conflict);
		vi.spyOn(store, 'list')
			.mockResolvedValueOnce({ ok: true, value: [current] })
			.mockResolvedValueOnce({ ok: true, value: [first] });
		expect(await run(store, null)).toEqual(conflict);
		vi.spyOn(store, 'list').mockResolvedValueOnce({ ok: false, problem: 'blocked' });
		expect(await run(store, null)).toEqual({ status: 'failed', problem: 'blocked' });
		vi.spyOn(store, 'list').mockRejectedValueOnce(new Error('unavailable'));
		expect(await run(store, null)).toEqual({ status: 'failed', problem: 'unavailable' });
	});
	it('rolls back additions if another tab deletes a hike while the ZIP is being checked', async () => {
		const store = new InMemoryHikeLibrary();
		const old = value(await store.save(walk(), null));
		const other = value(await store.save(walk('two'), null));
		const file = await snapshot(store);
		value(await store.remove(other.id, other.revision));
		const read = file.arrayBuffer.bind(file);
		vi.spyOn(file, 'arrayBuffer').mockImplementation(async () => {
			value(await store.remove(old.id, old.revision));
			return read();
		});
		expect(await run(store, file)).toEqual({ status: 'failed', problem: 'conflict' });
		expect(value(await store.list())).toEqual([]);
	});
	it('checks every record, path, count, version, checksum and address before applying any rows', async () => {
		const store = new InMemoryHikeLibrary();
		const existing = value(await store.save(walk('local'), null));
		const badRows = [
			row,
			{ ...row, address: crypto.randomUUID() },
			{ ...row, hike: walk('second') },
			{ address: crypto.randomUUID(), hike: { ...walk('second'), title: '' } },
			{ ...row, hike: { ...walk('second'), future: true } }
		];
		const invalid = [
			[manifest(1, 2), ...pair],
			[manifest(), pair[0], { path: 'hikes/1.gpx', text: 'not a GPX file' }],
			[manifest(), ...pair, manifest()],
			[manifest(2), ...pair],
			[manifest(), pair[0], { path: '../1.gpx', text: 'no' }],
			...badRows.map((bad) => [
				manifest(2),
				...pair,
				json('hikes/2.json', bad),
				{ path: 'hikes/2.gpx', text: gpxDocument(row.hike) }
			])
		];
		for (const items of invalid) expect(await run(store, archive(items).contents)).toEqual(damaged);
		const bytes = Buffer.from(await archive([manifest(), ...pair]).contents.arrayBuffer());
		const central = bytes.readUInt32LE(bytes.length - 6);
		for (const offset of [
			0,
			6,
			26,
			30,
			central,
			central + 8,
			central + 42,
			central + 46,
			bytes.length - 22,
			bytes.length - 12,
			bytes.indexOf('<trk>')
		]) {
			const changed = Buffer.from(bytes);
			changed.writeUInt8(changed.readUInt8(offset) ^ 1, offset);
			expect(await run(store, new Blob([changed]))).toEqual(damaged);
		}
		expect(await run(store, new Blob([bytes.subarray(0, -1)]))).toEqual(damaged);
		expect(value(await store.list())).toEqual([existing]);
	});
	it('refuses impossible lengths before unpacking or reading a large file', async () => {
		const store = new InMemoryHikeLibrary();
		const file = new Blob();
		Object.defineProperty(file, 'size', { value: maxBytes + 1 });
		const read = vi.spyOn(file, 'arrayBuffer');
		expect(await run(store, file)).toMatchObject({ problem: 'large' });
		expect(read).not.toHaveBeenCalled();
		const bytes = Buffer.from(android);
		const central = bytes.readUInt32LE(bytes.length - 6);
		const descriptor = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x07, 0x08]));
		const unpack = vi.fn(inflateRaw);
		for (const [length, problem] of [
			[maxBytes, 'large'],
			[1, 'damaged']
		] as const) {
			bytes.writeUInt32LE(length, central + 24);
			bytes.writeUInt32LE(length, descriptor + 12);
			expect(
				await transfer(store, new Blob([bytes]), unpack, () => crypto.randomUUID())
			).toMatchObject({ problem });
		}
		expect(unpack).toHaveBeenCalledOnce();
		expect(value(await store.list())).toEqual([]);
	});
	it('reads the Android LibraryArchiveWriter fixture, retaining timing, pauses, accented names and the original line', async () => {
		const store = new InMemoryHikeLibrary();
		const file = new Blob([android]);
		expect(await run(store, file)).toEqual({
			status: 'restored',
			added: 2,
			kept: [],
			android: true
		});
		const first = value(await store.load('android/f20d72c6-3790-4400-81d1-eaac5e4dcb8c')).hike;
		expect(first).toMatchObject({
			title: 'Fő út',
			sharedBy: 'Hiker',
			notes: 'A note with accents and 🥾',
			startsAt: 1714471200000,
			figures: { distanceMeters: 224.3, durationSeconds: 480 },
			places: [{ name: 'Quelle', kind: 'water source', note: 'Fresh water' }]
		});
		expect(first.route[2]).toMatchObject({ startsSegment: true, seconds: 350 });
		const second = value(await store.load('android/9ac292e0-7c5e-46ae-a871-85513ffd821c')).hike;
		expect(second.original?.route[1]?.latitude).toBe(46.102);
		expect(await run(store, file)).toMatchObject({ added: 0 });
	});
	it('checks Android photo originals without retaining them and requires completion', async () => {
		const store = new InMemoryHikeLibrary();
		const header = json('library.json', {
			format: 'openhikes-library',
			version: 1,
			hikeCount: 1,
			createdAtEpochMillis: 0
		});
		const photo = { path: 'hikes/1/photos/1.jpg', text: 'original' };
		const hike = json('hikes/1/hike.json', {
			id: 'h',
			title: 'Lake',
			dateEpochMillis: 1714471200000,
			distanceMeters: 5,
			route: [
				{ lat: 47, lon: 12 },
				{ lat: 47, lon: 12.01, provenance: 'INFERRED' }
			],
			places: [{ id: 'p', lat: 47, lon: 12 }],
			photos: [{ id: 'a' }, { id: 'b', file: 'photos/1.jpg' }]
		});
		const end = json('library-complete.json', { hikeCount: 1, photoCount: 1 });
		for (const rows of [
			[header, photo, hike],
			[header, hike, end],
			[header, photo, hike, json(end.path, { hikeCount: 1, photoCount: 0 })]
		]) {
			expect(await run(store, archive(rows).contents)).toEqual(damaged);
		}
		expect(await run(store, archive([header, photo, hike, end]).contents)).toMatchObject({
			added: 1
		});
		expect(value(await store.load('android/h')).hike.route[1]?.inferred).toBe(true);
	});
});
