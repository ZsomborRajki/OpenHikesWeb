// ReliefShading.swift and ReliefShading.kt. The web uses the latter's
// dark overlay, designed for MapLibre where we cannot read the land below
// the image. ImageData takes straight RGB and the canvas premultiplies it.
import { RELIEF_MIN_ZOOM, type ReliefGrid } from '#lib/tiles/relief-grid.ts';
import { INK } from './carto-palette.ts';
import { colorFor } from './palettes.ts';
import { curveValue, stopsOf } from './zoom-curves.ts';

const LIGHT = {
	shadow: [0.16, 0.18, 0.21],
	sun: [1, 0.99, 0.93],
	strength: 0.55,
	steepness: 0.06
} as const;
const DARK = {
	shadow: [0.02, 0.03, 0.04],
	sun: [1, 0.96, 0.84],
	strength: 0.12,
	steepness: 0.03
} as const;
const EXAGGERATION = [1.8, 1.6, 1.45, 1.3];
const KNEE = 1.5;
const SHADOW = 0.36 / (1 - Math.exp(-KNEE));

// A sun at 315° and 45° altitude has horizontal components -0.5,
// -0.5. Flat ground is neutral so unshaded land keeps its own colors.
function light(heights: Float32Array, at: number, width: number, run: number) {
	const east = (Number(heights[at + 1]) - Number(heights[at - 1])) * run;
	const south = (Number(heights[at + width]) - Number(heights[at - width])) * run;
	const length = Math.sqrt(1 + east * east + south * south);
	const up = Math.SQRT1_2;
	const lit = Math.max(0, (up + 0.5 * (east + south)) / length);
	return { shade: (lit - up) / (lit < up ? up : 1 - up), steep: 1 - 1 / length };
}

export function reliefPixels(grid: ReliefGrid, dark: boolean): Uint8ClampedArray<ArrayBuffer> {
	const { tile, heights, width, broad, metersPerSample } = grid;
	const pixels = new Uint8ClampedArray(width * width * 4);
	const look = dark ? DARK : LIGHT;
	const exaggeration = EXAGGERATION[tile.zoom - RELIEF_MIN_ZOOM] ?? 1.2;
	for (let row = 1; row < width - 1; row++) {
		const run = exaggeration / (2 * Number(metersPerSample[row]));
		for (let col = 1; col < width - 1; col++) {
			const at = row * width + col;
			if (Number.isNaN(heights[at])) continue;
			const fine = light(heights, at, width, run);
			if (Number.isNaN(fine.shade)) continue;
			const wide = light(broad, at, width, run);
			const shade = Number.isNaN(wide.shade)
				? fine.shade
				: fine.shade + 0.45 * (wide.shade - fine.shade);
			const intensity = shade < 0 ? (Math.exp(KNEE * shade) - 1) * SHADOW : shade * look.strength;
			const opacity = intensity - fine.steep * look.steepness;
			if (opacity === 0) continue;
			const [r, g, b] = opacity < 0 ? look.shadow : look.sun;
			pixels[at * 4] = r * 255;
			pixels[at * 4 + 1] = g * 255;
			pixels[at * 4 + 2] = b * 255;
			pixels[at * 4 + 3] = 255 * Math.abs(opacity);
		}
	}
	return pixels;
}

// ReliefContours.swift and VectorTileContourFigures.swift. Widths are
// logical pixels, before drawing at twice the resolution of a tile.
const PLAIN = stopsOf('12 .35 14 .4 17 .6');
const INDEX = stopsOf('12 .55 14 .7 17 1');
const FIGURE = stopsOf('13 8 16 8 17 9');

export function contourStyle(zoom: number, dark: boolean) {
	const palette = dark ? 'dark' : 'terrain';
	return {
		line: colorFor(palette, INK.contour, 'line'),
		plain: { width: curveValue(PLAIN, zoom), alpha: dark ? 0.24 : 0.32 },
		index: { width: curveValue(INDEX, zoom), alpha: dark ? 0.4 : 0.46 },
		ink: colorFor(palette, INK.height, 'text'),
		size: curveValue(FIGURE, zoom),
		halo: colorFor(palette, '#FFFFFF', 'halo'),
		haloWidth: 1.2
	};
}
