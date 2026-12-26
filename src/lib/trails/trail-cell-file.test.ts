import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { packedFile, step, strings } from '#lib/tiles/packed-bytes.fixtures.ts';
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

describe('a square of day hikes', () => {
	it('makes exactly the app’s lines from the two whole squares', async () => {
		const results = [];
		for (const tile of CELLS) {
			const read = await readTrailCell(readFileSync(goldenCellFile(tile)), inflateRaw);
			if (!read.ok) throw new Error(read.problem);
			const lines = read.relations.map((relation) => [
				[relation.id],
				...assemble(relation).map(({ latitude, longitude }) => [
					Math.round(latitude * 1e6),
					Math.round(longitude * 1e6)
				])
			]);
			results.push(createHash('sha256').update(JSON.stringify(lines)).digest('hex'));
		}
		expect(results).toEqual(SWIFT_LINES);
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
