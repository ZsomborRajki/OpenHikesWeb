import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { envelope, packedFile, step, strings, varint } from '#lib/tiles/packed-bytes.fixtures.ts';
import { assemble } from './curated-trail-decoding.ts';
import { readTrailCell } from './trail-cell-file.ts';
import { CELLS, goldenCellFile } from './trail-cell.fixtures.ts';

// SHA-256 of Swift JSONEncoder output, one array per cell. Each relation
// contributes [[id], [latitude, longitude], ...] in millionths of a degree,
// including [[id]] alone for a line CuratedTrailDecoding.assemble rejects.
const SWIFT_LINES = [
	'bbb7ced01ff402a39db589f73b1608e9201f941eb164cb5cc052943cf23ebfbb',
	'ec7cdd94990d594e2981f81a2e54346279b306be5e78a96956f1b28b5bd21440'
];

// Valid encodings with many tiny entries. No truncated count or bad index
// should be responsible for refusing these.
function repeated(times: number, bytes: number[]): number[] {
	return Array.from({ length: times }, () => bytes).flat();
}

describe('a square of day hikes', () => {
	it('makes exactly the app’s lines from the two whole squares', async () => {
		const results = [];
		for (const tile of CELLS) {
			const read = await readTrailCell(readFileSync(goldenCellFile(tile)), inflateRaw);
			if (!read.ok) throw new Error(read.problem);
			const lines = read.relations.map((relation) => [
				[relation.id],
				...(assemble(relation)?.route ?? []).map(({ latitude, longitude }) => [
					Math.round(latitude * 1e6),
					Math.round(longitude * 1e6)
				])
			]);
			results.push(createHash('sha256').update(JSON.stringify(lines)).digest('hex'));
		}
		expect(results).toEqual(SWIFT_LINES);
	});

	it.each([
		{ kind: 'declared body', length: 1_048_577, payload: [1] },
		{ kind: 'packed payload', length: 1, payload: new Uint8Array(1_048_577) }
	])('refuses an oversized $kind before asking the inflater', async ({ length, payload }) => {
		const file = envelope({
			magic: 'OHTC',
			version: 1,
			method: 1,
			length,
			payload
		});
		let inflated = false;
		const read = await readTrailCell(file, () => {
			inflated = true;
			return Promise.resolve(new Uint8Array());
		});
		expect(inflated).toBe(false);
		expect(read).toEqual({ ok: false, problem: 'corrupt' });
	});

	it.each([
		{ kind: 'strings', body: [1, ...varint(8193), ...repeated(8193, [0]), 0] },
		{ kind: 'relations', body: [1, 0, ...varint(4097), ...repeated(4097, [0, 0, 0])] },
		{
			kind: 'tags across relations',
			body: [1, 1, 0, 2, ...repeated(2, [0, ...varint(16385), ...repeated(16385, [0, 0]), 0])]
		},
		{
			kind: 'ways in a relation',
			body: [1, 1, 0, 1, 0, 0, ...varint(500), ...repeated(500, [0, 0])]
		},
		{
			kind: 'ways across relations',
			body: [1, 1, 0, 100, ...repeated(100, [0, 0, ...varint(330), ...repeated(330, [0, 0])])]
		},
		{
			kind: 'points across ways',
			body: [
				1,
				1,
				0,
				1,
				0,
				0,
				...varint(164),
				...repeated(164, [0, ...varint(2000), ...repeated(2000, [0, 0])])
			]
		}
	])('refuses too many $kind', async ({ body }) => {
		expect(await readTrailCell(packedFile('OHTC', 1, Uint8Array.from(body)), inflateRaw)).toEqual({
			ok: false,
			problem: 'corrupt'
		});
	});

	it.each(
		[
			[0, 0, 0],
			[1, 0, 0, 1],
			[1, 0, 1, 0, 1, 0, 0, 0],
			[1, ...strings(['']), 1, 0, 0, 1, 0, 1, ...step(91), 0],
			[1, ...strings(['']), 1, 0, 0, 1, 0, 1, 0, ...step(-181)]
		].map((bytes) => ({ bytes }))
	)('rejects a corrupt body $bytes', async ({ bytes }) => {
		const file = packedFile('OHTC', 1, Uint8Array.from(bytes));
		expect(await readTrailCell(file, inflateRaw)).toEqual({ ok: false, problem: 'corrupt' });
	});
});
