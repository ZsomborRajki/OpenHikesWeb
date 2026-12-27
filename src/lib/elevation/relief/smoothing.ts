// ReliefSmoothing.swift. Both filters leave a missing height missing,
// ignoring holes in the neighborhood when averaging the heights we have.
const RADIUS = 7;
const PASSES = 3;
export const BROAD_REACH = RADIUS * PASSES;

export function reach(sigma: number): number {
	return Math.ceil(2.5 * sigma);
}

function weights(sigma: number): Float32Array {
	const radius = reach(sigma);
	return Float32Array.from({ length: 2 * radius + 1 }, (_, tap) =>
		Math.exp(-((tap - radius) ** 2) / (2 * sigma * sigma))
	);
}

function smoothed(
	values: Float32Array,
	at: number,
	step: number,
	width: number,
	kernel: Float32Array
): number {
	if (Number.isNaN(values[at])) return NaN;
	const radius = (kernel.length - 1) / 2;
	const along = step === 1 ? at % width : Math.floor(at / width);
	const last = Math.min(radius, width - 1 - along);
	let total = 0;
	let weight = 0;
	for (let delta = Math.max(-along, -radius); delta <= last; delta++) {
		const value = values[at + delta * step];
		if (value === undefined || Number.isNaN(value)) continue;
		const portion = kernel[delta + radius] ?? 0;
		total += value * portion;
		weight += portion;
	}
	return total / weight;
}

function gaussian(values: Float32Array, sigmas: Float64Array, step: number): Float32Array {
	const width = sigmas.length;
	const result = new Float32Array(values.length);
	for (const [row, sigma] of sigmas.entries()) {
		const kernel = weights(sigma);
		for (let col = 0; col < width; col++) {
			const at = row * width + col;
			result[at] = smoothed(values, at, step, width, kernel);
		}
	}
	return result;
}

export function fineSlopes(
	values: Float32Array,
	across: Float64Array,
	down: Float64Array
): Float32Array {
	return gaussian(gaussian(values, across, 1), down, across.length);
}

// A running average keeps the cost of the broad smoothing independent
// of its radius. Accumulate in doubles, storing only the result as floats.
function mean(values: Float32Array, result: Float32Array, width: number, step: number): void {
	for (let line = 0; line < width; line++) {
		const start = step === 1 ? line * width : line;
		let sum = 0;
		let count = 0;
		const add = (position: number, sign: number) => {
			const value = values[start + position * step] ?? NaN;
			if (Number.isNaN(value)) return;
			sum += sign * value;
			count += sign;
		};
		for (let i = 0; i <= RADIUS; i++) add(i, 1);
		for (let i = 0; i < width; i++) {
			const index = start + i * step;
			result[index] = Number.isNaN(values[index]) ? NaN : sum / count;
			if (i >= RADIUS) add(i - RADIUS, -1);
			if (i + RADIUS + 1 < width) add(i + RADIUS + 1, 1);
		}
	}
}

export function broadSlopes(fine: Float32Array, width: number): Float32Array {
	const rows = new Float32Array(fine.length);
	const broad = new Float32Array(fine.length);
	for (let pass = 0; pass < PASSES; pass++) {
		mean(pass === 0 ? fine : broad, rows, width, 1);
		mean(rows, broad, width, width);
	}
	return broad;
}
