import type { SquareTile } from '#lib/tiles/tile-manifest.ts';

// Sending just an id cancels a read. Only the finished tile crosses
// the worker boundary, as a vector tile or a transparent relief image.
export interface TileRequest {
	id: number;
	tile?: SquareTile;
	dark?: boolean;
	feet?: boolean;
	ground?: boolean;
}

export interface TileResult {
	partial: boolean;
	archive?: string | undefined;
	revision?: number;
	retired?: boolean;
	data?: ArrayBuffer | ImageBitmap;
}

export interface TileReply extends TileResult {
	id: number;
}
