import { describe, expect, it } from 'vitest';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { envelope, packedFile, varint } from '#lib/tiles/packed-bytes.fixtures.ts';
import { heightAt, readElevationSquare, UNKNOWN_HEIGHT } from './elevation-square-file.ts';
import { encodedElevationBody, encodedElevationSquare } from './elevation-square.fixtures.ts';

/** A square of `rows` by `columns` posts, each height from `height`. */
function squareOf(rows: number, columns: number, height: (index: number) => number) {
	return {
		rows,
		columns,
		heights: Int16Array.from({ length: rows * columns }, (_, i) => height(i))
	};
}

async function read(file: Uint8Array) {
	return readElevationSquare(file, inflateRaw);
}

describe('an elevation square file', () => {
	it.each([
		[450, 450],
		[450, 300],
		[450, 45]
	])('reads a square of %i by %i back post for post', async (rows, columns) => {
		const square = squareOf(rows, columns, (index) => 400 + ((index * 7919) % 2600) - 1300);

		const back = await read(encodedElevationSquare(square));

		expect(back.ok && back.square.rows).toBe(rows);
		expect(back.ok && back.square.columns).toBe(columns);
		expect(back.ok && back.square.heights).toEqual(square.heights);
	});

	it('reads the extremes and posts with no height back exactly, across every wrap', async () => {
		const extremes = [32_767, -32_767, UNKNOWN_HEIGHT, 0, 32_767, UNKNOWN_HEIGHT, -1, 1];
		const square = squareOf(4, 2, (index) => extremes[index] ?? 0);

		const back = await read(encodedElevationSquare(square));

		expect(back.ok && [...back.square.heights]).toEqual(extremes);
		expect(back.ok && heightAt(back.square, 2)).toBeNull();
		expect(back.ok && heightAt(back.square, 0)).toBe(32_767);
	});

	it('packs a slope to a fraction of two bytes a post', () => {
		const square = squareOf(450, 450, (index) => 500 + Math.floor(index / 450) * 2 + (index % 450));

		expect(encodedElevationSquare(square).length).toBeLessThan(450 * 450 * 2 * 0.05);
	});

	it('reads a stored body as well as a packed one', async () => {
		const square = squareOf(2, 3, (index) => index * 100);
		const body = encodedElevationBody(square);
		const stored = envelope({
			magic: 'OHEL',
			version: 1,
			method: 0,
			length: body.length,
			payload: body
		});

		expect((await read(stored)).ok).toBe(true);
	});

	it('refuses bytes cut short', async () => {
		const body = encodedElevationBody(squareOf(2, 2, () => 0));
		const stored = envelope({
			magic: 'OHEL',
			version: 1,
			method: 0,
			length: body.length,
			payload: body
		});
		const packed = encodedElevationSquare(squareOf(450, 450, (index) => index % 977));

		expect(await read(stored.subarray(0, stored.length - 1))).toEqual({
			ok: false,
			problem: 'truncated'
		});
		expect(await read(packed.subarray(0, packed.length - 1))).toEqual({
			ok: false,
			problem: 'corrupt'
		});
	});

	it('refuses another square file’s bytes', async () => {
		expect(await read(packedFile('OHGS', 1, Uint8Array.from([0, 0, 0])))).toEqual({
			ok: false,
			problem: 'notASquare'
		});
	});

	it.each([
		['more posts than it says', [...varint(2), ...varint(2), ...new Array<number>(10).fill(0)]],
		['fewer posts than it says', [...varint(2), ...varint(2), ...new Array<number>(6).fill(0)]],
		['no rows', [...varint(0), ...varint(2)]],
		[
			'a side past a degree’s rows',
			[...varint(3601), ...varint(1), ...new Array<number>(7202).fill(0)]
		]
	])('refuses a body with %s', async (_, body) => {
		expect(await read(packedFile('OHEL', 1, Uint8Array.from(body)))).toEqual({
			ok: false,
			problem: 'corrupt'
		});
	});
});
