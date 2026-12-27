import type { SquareTile } from '#lib/tiles/tile-manifest.ts';

export const GOLDEN_CELLS = new URL('./fixtures/', import.meta.url);
export const CELLS = [
	{ zoom: 11, x: 753, y: 556 },
	{ zoom: 11, x: 753, y: 557 }
];

export function goldenCellFile({ x, y }: SquareTile): URL {
	return new URL(`${String(x)}-${String(y)}.bin`, GOLDEN_CELLS);
}
