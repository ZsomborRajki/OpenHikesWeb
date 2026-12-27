import type { SquareTile } from '#lib/tiles/tile-manifest.ts';

// On a golden elevation square unless a test asks for another latitude.
export function tileAt(zoom: number, latitude = 47.73, longitude = 12.95): SquareTile {
	const count = 2 ** zoom;
	const mercator = Math.asinh(Math.tan((latitude * Math.PI) / 180));
	return {
		zoom,
		x: Math.floor(((longitude + 180) * count) / 360),
		y: Math.floor(((1 - mercator / Math.PI) * count) / 2)
	};
}
