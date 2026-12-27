import { describe, it, expect } from 'vitest';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { packedFile, step, strings } from '#lib/tiles/packed-bytes.fixtures.ts';
import { readRouteSquare, joined } from './route-square.ts';

const header = [
	1,
	...strings(['network', 'nwn', 'rwn']),
	2,
	...step(1),
	1,
	0,
	1,
	...step(2),
	1,
	0,
	2
];
const line = [3, 2, 1, 0, 2, ...step(1), ...step(179), ...step(1), ...step(-358)];
function read(body: number[]) {
	return readRouteSquare(packedFile('OHRS', 1, Uint8Array.from(body)), inflateRaw);
}
describe('a square of marked routes', () => {
	it('stacks all networks, joins adjacent ways in either direction and unwraps longitude', async () => {
		const [group, other] = await read([
			...header,
			3,
			...line,
			3,
			2,
			1,
			0,
			2,
			0,
			0,
			0,
			2,
			4,
			0,
			2,
			0,
			0,
			0,
			2
		]);
		expect(group?.mask).toBe(6);
		expect(other?.mask).toBe(8);
		expect(group?.routes.map((r) => r.id)).toEqual([1, 3]);
		expect(group?.lines[0]).toEqual([
			[179, 1],
			[181, 2]
		]);
		expect(
			joined([
				[
					[1, 0],
					[2, 0]
				],
				[
					[3, 0],
					[2, 0]
				],
				[
					[0, 0],
					[1, 0]
				]
			])
		).toEqual([
			[
				[3, 0],
				[2, 0],
				[1, 0],
				[0, 0]
			]
		]);
	});
	it.each([
		[...header, 1, ...line, 0],
		[...header, 1, 5, 0, 0],
		[...header, 1, 3, 1, 2, 0],
		[1, 0, 1, 0, 0, 0],
		[...header, 1, 2, 0, 2, 0]
	])('rejects invalid counts, ids, networks, indices and trailing data', async (...body) => {
		await expect(read(body)).rejects.toThrow();
	});
});
