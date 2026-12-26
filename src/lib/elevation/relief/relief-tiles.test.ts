import { packedFile } from '#lib/tiles/packed-bytes.fixtures.ts';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { InMemorySquareSource } from '#lib/tiles/adapters/in-memory-square-source.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import type { ReliefGrid } from '#lib/tiles/relief-grid.ts';
import type { SquareSource } from '#lib/tiles/square-source.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';
import { goldenElevationFile } from '../elevation-square.fixtures.ts';
import { ReliefTiles } from './relief-tiles.ts';
import { tileAt } from './relief.fixtures.ts';

const signal = new AbortController().signal;
const key = 'elevation/12/1543/338';
const file = new Uint8Array(readFileSync(goldenElevationFile({ row: 338, column: 1543 })));

function reader(squares: SquareSource, archive = () => 'copernicus') {
	return new ReliefTiles({ squares, inflate: inflateRaw }, archive);
}

async function gridOf(tiles: ReliefTiles, tile: SquareTile): Promise<ReliefGrid> {
	const { grid } = await tiles.tile(tile, signal);
	if (!grid) throw new Error('No relief on the golden square');
	return grid;
}

function sharedEdge(a: ReliefGrid, b: ReliefGrid, vertical: boolean) {
	const { width, margin, side } = a;
	const differences = [];
	for (const surface of ['heights', 'broad'] as const) {
		for (let delta = -2; delta <= 2; delta++) {
			for (let pos = 0; pos < side; pos++) {
				const at = vertical
					? (margin + delta) * width + margin + pos
					: (margin + pos) * width + margin + delta;
				const first = Number(a[surface][at + side * (vertical ? width : 1)]);
				differences.push(Math.abs(first - Number(b[surface][at])));
			}
		}
	}
	return Math.max(...differences);
}

describe('terrain tiles from the elevation archive', () => {
	it('refuses oversized squares before allocating the unpacked body', async () => {
		const inflate = vi.fn(inflateRaw);
		const squares = new InMemorySquareSource({
			[key]: packedFile('OHEL', 1, new Uint8Array(405011))
		});
		const tiles = new ReliefTiles({ squares, inflate }, () => 'one');
		expect(await tiles.tile(tileAt(19), signal)).toMatchObject({ partial: true });
		expect(inflate).not.toHaveBeenCalled();
	});
	it('draws identical ground for both neighbors through the scaling margin', async () => {
		const squares = new InMemorySquareSource({ [key]: file });
		const read = vi.spyOn(squares, 'square');
		const tiles = reader(squares);
		const tile = tileAt(19);
		const center = await gridOf(tiles, tile);
		const east = await gridOf(tiles, { ...tile, x: tile.x + 1 });
		const south = await gridOf(tiles, { ...tile, y: tile.y + 1 });
		// The fixture only retains posts within 100 m of the pinned points.
		const known = center.heights.filter(Number.isFinite);
		expect(Math.min(...known)).toBeCloseTo(642.22, 1);
		expect(Math.max(...known)).toBeCloseTo(706.15, 1);
		expect(sharedEdge(center, east, false)).toBe(0);
		expect(sharedEdge(center, south, true)).toBe(0);
		expect(read).toHaveBeenCalledTimes(1);
	});
	it('deduplicates concurrent decodes and drops cached heights when the archive changes', async () => {
		let version = 'one';
		const inflate = vi.fn(inflateRaw);
		const squares = new InMemorySquareSource({ [key]: file });
		const tiles = new ReliefTiles({ squares, inflate }, () => version);
		const tile = tileAt(17);
		await Promise.all([gridOf(tiles, tile), gridOf(tiles, tile)]);
		expect(inflate).toHaveBeenCalledTimes(1);
		version = 'two';
		expect((await tiles.tile(tile, signal)).archive).toBe('two');
		expect(inflate).toHaveBeenCalledTimes(2);
	});
	it('shares a complete native grid between shading and ground until retirement', async () => {
		let archive = 'one';
		const squares = new InMemorySquareSource({ [key]: file });
		const tiles = reader(squares, () => archive);
		const tile = tileAt(14);
		const [first, other] = await Promise.all([gridOf(tiles, tile), gridOf(tiles, tile)]);
		expect(other).toBe(first);
		expect(await gridOf(tiles, tile)).toBe(first);
		archive = 'two';
		expect(await gridOf(tiles, tile)).not.toBe(first);
	});
	it('keeps available heights, leaves a gap for unknown squares and asks for those again', async () => {
		const squares = new InMemorySquareSource({
			[key]: file,
			'elevation/12/1543/337': 'unavailable'
		});
		const read = vi.spyOn(squares, 'square');
		const tiles = reader(squares);
		const tile = tileAt(13);
		const answer = await tiles.tile(tile, signal);
		expect(answer.partial).toBe(true);
		expect(answer.grid?.heights.some(Number.isNaN)).toBe(true);
		expect(answer.grid?.heights.some(Number.isFinite)).toBe(true);
		await tiles.tile(tile, signal);
		expect(read).toHaveBeenCalledTimes(3);
		expect(read.mock.calls.at(-1)?.[1]).toEqual({ zoom: 12, x: 1543, y: 337 });
	});
	it('does no work below the first shaded scale and skips empty sea tiles', async () => {
		const squares = new InMemorySquareSource();
		const read = vi.spyOn(squares, 'squares');
		const tiles = reader(squares);
		expect(await tiles.tile(tileAt(10), signal)).toEqual({ partial: false });
		expect(read).not.toHaveBeenCalled();
		expect(await tiles.tile(tileAt(11), signal)).toEqual({ partial: false, archive: 'copernicus' });
	});
	it('bounds the number of decoded squares held as the map moves', async () => {
		const squares = new InMemorySquareSource();
		const read = vi.spyOn(squares, 'square');
		const tiles = reader(squares);
		for (let i = 0; i < 33; i++) await tiles.tile(tileAt(17, 47.73, i + 0.05), signal);
		read.mockClear();
		await tiles.tile(tileAt(17, 47.73, 32.05), signal);
		expect(read).not.toHaveBeenCalled();
		await tiles.tile(tileAt(17, 47.73, 0.05), signal);
		expect(read).toHaveBeenCalledTimes(1);
	});
	it('does not retry a cancelled tile or mix squares through repeated retirements', async () => {
		const squares = new InMemorySquareSource({ [key]: file });
		const tiles = reader(squares);
		await expect(tiles.tile(tileAt(17), AbortSignal.abort())).rejects.toMatchObject({
			name: 'AbortError'
		});
		let version = 0;
		const unstable = reader(squares, () => String(++version));
		expect(await unstable.tile(tileAt(17), signal)).toEqual({ partial: true });
	});
});
