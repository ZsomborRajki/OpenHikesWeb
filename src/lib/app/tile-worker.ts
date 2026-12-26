// A tile can be panned past while another still needs one of its squares.
// Each worker keeps a square source and cancels individual readers.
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
	feet: boolean
) => Promise<TileResult>;

export function serveTiles(draw: Draw): void {
	const active = new Map<number, AbortController>();
	self.onmessage = ({ data: { id, tile, dark, feet } }: MessageEvent<TileRequest>) => {
		if (!tile) {
			active.get(id)?.abort();
			return;
		}
		const controller = new AbortController();
		active.set(id, controller);
		const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
		void draw(tile, signal, dark === true, feet === true)
			.then(
				(answer) => {
					if (!controller.signal.aborted)
						self.postMessage({ id, ...answer }, { transfer: answer.data ? [answer.data] : [] });
					else if (answer.data && 'close' in answer.data) answer.data.close();
				},
				() => {
					if (!controller.signal.aborted) self.postMessage({ id, partial: true });
				}
			)
			.finally(() => active.delete(id));
	};
}
