import { describe, expect, it } from 'vitest';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { envelope, step, strings, varint } from '#lib/tiles/packed-bytes.fixtures.ts';
import {
	encodedSquare,
	encodedSquareBody,
	goldenSquares,
	wayThrough
} from './trail-graph-square.fixtures.ts';
import { readTrailGraphSquare, type TrailGraphSquareFile } from './trail-graph-square-file.ts';

const PATH = wayThrough(
	10,
	'path',
	{ name: 'Local Path', hikingRoute: 'Alpine Route', surface: 'gravel', tracktype: 'grade2' },
	[
		[1, 47.63, 12.86],
		[2, 47.631, 12.86]
	]
);
/** A way of every other tag, ending past 2^31 in id and south-west of Greenwich. */
const STEPS = wayThrough(
	7,
	'steps',
	{ sacScale: 'mountain_hiking', trailVisibility: 'good', access: 'yes' },
	[
		[2, 47.631, 12.86],
		[9_000_000_001, -33.9, -70.1]
	]
);

function square(...ways: TrailGraphSquareFile['ways']): TrailGraphSquareFile {
	return { coordinateScale: 1_000_000, ways };
}

/** A file whose body is `body`, stored. */
function stored(body: readonly number[]): Uint8Array {
	return envelope({ magic: 'OHGS', version: 1, method: 0, length: body.length, payload: body });
}

async function problemOf(file: Uint8Array): Promise<string> {
	const read = await readTrailGraphSquare(file, inflateRaw);
	return read.ok ? 'read' : read.problem;
}

describe('a trail graph square', () => {
	it('reads back as the trails it was written with, by id', async () => {
		const read = await readTrailGraphSquare(encodedSquare(square(PATH, STEPS)), inflateRaw);

		expect(read).toEqual({ ok: true, square: square(STEPS, PATH) });
	});

	it('gives the same body for the same trails in any order', () => {
		expect(encodedSquareBody(square(PATH, STEPS))).toEqual(encodedSquareBody(square(STEPS, PATH)));
	});

	it('reads a square with no trails in it', async () => {
		expect(await readTrailGraphSquare(encodedSquare(square()), inflateRaw)).toEqual({
			ok: true,
			square: square()
		});
	});

	it('reads a packed square', async () => {
		const many = Array.from({ length: 50 }, (_, index) =>
			wayThrough(100 + index, 'track', { surface: 'gravel' }, [
				[1000 + index, 47.6 + index / 1000, 12.9],
				[2000 + index, 47.6 + index / 1000, 12.91]
			])
		);
		const file = encodedSquare(square(...many));

		expect(file[5]).toBe(1);
		expect(await readTrailGraphSquare(file, inflateRaw)).toEqual({
			ok: true,
			square: square(...many)
		});
	});

	it('refuses bytes that are not a square', async () => {
		const file = envelope({ magic: 'OHTC', version: 1, method: 0, length: 1, payload: [0] });

		expect(await problemOf(file)).toBe('notASquare');
	});

	it('refuses a square cut short', async () => {
		expect(await problemOf(encodedSquare(square(PATH)).subarray(0, 5))).toBe('truncated');
	});

	it.each([
		['another version', { version: 2, method: 0 }, 'unsupportedVersion'],
		['another packing', { version: 1, method: 3 }, 'unsupportedMethod']
	])('refuses a square of %s', async (_, fields, problem) => {
		const file = envelope({ magic: 'OHGS', ...fields, length: 1, payload: [0] });

		expect(await problemOf(file)).toBe(problem);
	});

	it('refuses a node off the Earth', async () => {
		const offTheEarth = wayThrough(1, 'path', {}, [[1, 91, 0]]);

		expect(await problemOf(encodedSquare(square(offTheEarth)))).toBe('corrupt');
	});

	it('refuses a node past the antimeridian', async () => {
		const pastIt = wayThrough(1, 'path', {}, [[1, 0, 180.000001]]);

		expect(await problemOf(encodedSquare(square(pastIt)))).toBe('corrupt');
	});

	it.each([
		['a scale of nothing', [0, 0, 0]],
		['a scale past 32 bits', [...varint(2 ** 31), 0, 0]],
		['a count of ways past its bytes', [...varint(1_000_000), 0, 5]],
		['bytes after its last way', [...varint(1_000_000), 0, 0, 0]],
		['a highway past its strings', [...varint(1_000_000), ...strings(['path']), 1, 2, 1, 0, 0]],
		[
			'a tag past the last',
			[...varint(1_000_000), ...strings(['path']), 1, ...step(1), 0, ...varint(128), 0]
		],
		[
			'a node at a latitude no 32 bits hold',
			[
				...varint(2 ** 31 - 1),
				...strings(['path']),
				1,
				...step(1),
				0,
				0,
				1,
				...step(1),
				...step(-(2 ** 31) - 1),
				...step(0)
			]
		],
		[
			'way ids that step past what a number holds exactly',
			[
				...varint(1_000_000),
				...strings(['path']),
				4,
				...[1, 2, 3, 4].flatMap(() => [...step(2 ** 51), 0, 0, 0])
			]
		]
	])('refuses a square with %s', async (_, body) => {
		expect(await problemOf(stored(body))).toBe('corrupt');
	});

	it('reads the golden squares as the server wrote them, down to the last node', async () => {
		const reads = await Promise.all(
			Object.values(goldenSquares()).map((file) => readTrailGraphSquare(file, inflateRaw))
		);

		const squares = reads.map((read) => (read.ok ? read.square : null));
		const nodes = squares.map((read) => read?.ways.flatMap((way) => way.nodes));
		// 12/2194/1428 and 12/2195/1430 under the golden hikes, and 12/2195/1428 between them.
		expect(squares.map((read) => read?.ways.length)).toEqual([301, 282, 152]);
		expect(nodes.map((list) => list?.length)).toEqual([2970, 6658, 1532]);
		expect(nodes.map((list) => Math.max(...(list ?? []).map((node) => node.id)))).toEqual([
			14_405_935_725, 14_324_758_253, 14_244_112_003
		]);
		expect(squares[2]?.ways[0]).toMatchObject({
			id: 4_078_659,
			highway: 'tertiary',
			tags: { name: 'Schornstraße', hikingRoute: 'Wanderweg 59', surface: 'asphalt' }
		});
		expect(squares[2]?.ways[0]?.nodes[0]).toEqual({
			id: 21_628_059,
			latitude: 47_593_153,
			longitude: 12_986_754
		});
	});
});
