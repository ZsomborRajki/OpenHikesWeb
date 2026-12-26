import type { SquareTile } from '#lib/tiles/tile-manifest.ts';

export interface RouteRequest {
	id: number;
	tile?: SquareTile;
}
export interface RouteReply {
	id: number;
	partial: boolean;
	archive?: string;
	data?: Uint8Array<ArrayBuffer>;
}
