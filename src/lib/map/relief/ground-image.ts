import type { ReliefGrid } from '#lib/tiles/relief-grid.ts';

// Terrarium has no missing value. Interpolate only a small hole bracketed
// by valid samples, using the same margin on both sides of every tile.
function bridge(values: Float32Array, at: number, step: number) {
	for (let d = 1; d <= 8; d++) {
		const a = Number(values[at - step * d]),
			b = Number(values[at + step * d]);
		if (Number.isFinite(a + b)) return (a + b) / 2;
	}
	return NaN;
}

// A larger gap has no height to interpolate. Extend the rim a short
// distance into it, tapering to MapLibre's unloaded plane. The support
// fits inside the grid margin even at a tile edge. This is display-only:
// the measured elevation, shaded relief and contours keep their holes.
function taper({ heights, width, margin }: ReliefGrid) {
	const reach = Math.min(24, margin);
	const values = heights.slice();
	const steps = new Uint8Array(values.length);
	for (let d = 1; d < reach; d++) {
		let changed = false;
		for (let y = d; y < width - d; y++)
			for (let x = d; x < width - d; x++) {
				const at = y * width + x;
				if (Number.isFinite(values[at])) continue;
				const h = neighborHeight(values, steps, width, at, d);
				if (!Number.isFinite(h)) continue;
				values[at] = h;
				steps[at] = d;
				changed = true;
			}
		if (!changed) break;
	}
	return (at: number) => {
		const h = Number(values[at]);
		const t = Math.max(0, (Number(steps[at]) - reach / 3) / ((2 * reach) / 3));
		return Number.isFinite(h) ? h * (1 - t * t * (3 - 2 * t)) : 0;
	};
}

export function groundPixels(grid: ReliefGrid) {
	const { heights, margin, width, side } = grid;
	// The first samples of an otherwise empty tile can still carry the
	// neighboring ridge. Its margin must participate in the taper.
	if (!heights.some(Number.isFinite)) return;
	const pixels = new Uint8ClampedArray(side * side * 4);
	let fallback: ReturnType<typeof taper> | undefined;
	for (let i = 0; i < side * side; i++) {
		const at = (margin + Math.floor(i / side)) * width + margin + (i % side);
		let h = Number(heights[at]);
		if (Number.isNaN(h)) h = bridge(heights, at, 1);
		if (Number.isNaN(h)) h = bridge(heights, at, width);
		if (!Number.isFinite(h)) {
			fallback ??= taper(grid);
			h = fallback(at);
		}
		const encoded = Math.round((32768 + h) * 256);
		pixels[4 * i] = encoded >> 16;
		pixels[4 * i + 1] = (encoded >> 8) & 255;
		pixels[4 * i + 2] = encoded & 255;
		pixels[4 * i + 3] = 255;
	}
	return pixels;
}

function neighborHeight(
	values: Float32Array,
	steps: Uint8Array,
	width: number,
	at: number,
	d: number
) {
	let count = 0,
		sum = 0;
	for (let dy = -1; dy <= 1; dy++)
		for (let dx = -1; dx <= 1; dx++) {
			const index = at + dy * width + dx;
			const h = Number(values[index]);
			if (steps[index] === d || !Number.isFinite(h)) continue;
			sum += h;
			count++;
		}
	return count ? sum / count : NaN;
}
