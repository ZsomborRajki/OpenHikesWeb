// The map's local vector tiles. A request can end while its square is
// still needed by another tile, so cancellation belongs to the reader.
import { RouteTiles } from '#lib/map/adapters/route-tiles.ts';
import type { RouteRequest } from '#lib/map/routes/route-messages.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { HttpSquareSource } from '#lib/tiles/adapters/http-square-source.ts';
import { TILE_SERVER } from '#lib/tiles/tile-manifest.ts';

const source = new HttpSquareSource({
	server: TILE_SERVER,
	fetch: (url, init) => fetch(url, init)
});
const tiles = new RouteTiles(source, inflateRaw, () => source.archive('routes'));
const active = new Map<number, AbortController>();
self.onmessage = ({ data: { id, tile } }: MessageEvent<RouteRequest>) => {
	if (!tile) {
		active.get(id)?.abort();
		return;
	}
	const controller = new AbortController();
	active.set(id, controller);
	const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
	void tiles
		.tile(tile, signal)
		.then(
			(answer) => {
				if (!controller.signal.aborted)
					self.postMessage({ id, ...answer }, { transfer: [answer.data.buffer] });
			},
			() => {
				if (!controller.signal.aborted) self.postMessage({ id, partial: true });
			}
		)
		.finally(() => active.delete(id));
};
