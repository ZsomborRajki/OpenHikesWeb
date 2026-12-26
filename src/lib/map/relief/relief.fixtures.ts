import type { ReliefGrid } from '#lib/tiles/relief-grid.ts';

export function surface(height: (x: number, y: number) => number, zoom = 14): ReliefGrid {
	const side = 32;
	const margin = 8;
	const width = side + 2 * margin;
	const heights = Float32Array.from({ length: width * width }, (_, i) =>
		height((i % width) - margin, Math.floor(i / width) - margin)
	);
	return {
		width,
		side,
		margin,
		heights,
		broad: heights.slice(),
		metersPerSample: new Float32Array(width).fill(10),
		tile: { zoom, x: 20, y: 10 }
	};
}
