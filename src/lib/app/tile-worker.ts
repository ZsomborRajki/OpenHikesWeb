// A tile can be panned past while another still needs one of its squares.
// Each worker keeps a square source and cancels individual readers.
import { tileQueue } from '#lib/map/tile-queue.ts';
import type { TileRequest, TileResult } from '#lib/map/tile-messages.ts';
import { HttpSquareSource } from '#lib/tiles/adapters/http-square-source.ts';
import { TILE_SERVER, type SquareTile } from '#lib/tiles/tile-manifest.ts';

export const source = new HttpSquareSource({
	server: TILE_SERVER,
	fetch: (url, init) => fetch(url, init)
});

type Draw = (
	tile: SquareTile,
	signal: AbortSignal,
	dark: boolean,
	feet: boolean,
	ground: boolean
) => Promise<TileResult>;

export function serveTiles(set: 'routes' | 'elevation', draw: Draw): void {
	const enqueue = tileQueue(
		({ tile, dark, feet, ground }, signal) =>
			draw(
				tile,
				AbortSignal.any([signal, AbortSignal.timeout(30000)]),
				dark === true,
				feet === true,
				ground === true
			),
		(id, answer) =>
			self.postMessage({ id, ...answer }, { transfer: answer.data ? [answer.data] : [] }),
		() => source.archive(set)
	);
	self.onmessage = ({ data }: MessageEvent<TileRequest>) => enqueue(data);
}
