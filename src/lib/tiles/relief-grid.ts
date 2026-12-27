// ReliefHeights.swift. A tile in the elevation reader's hands and in the
// map painter's. A margin lets both of them see beyond the tile boundary.
import type { SquareTile } from './tile-manifest.ts';

export const RELIEF_MIN_ZOOM = 11;
export const RELIEF_TILE_SIZE = 256;

export interface ReliefGrid {
	readonly tile: SquareTile;
	readonly side: number;
	readonly width: number;
	readonly margin: number;
	readonly metersPerSample: Float32Array;
	/** One height per sample, NaN where no height is known. */
	readonly heights: Float32Array;
	/** The same ground smoothed further for the wide slopes. */
	readonly broad: Float32Array;
}
