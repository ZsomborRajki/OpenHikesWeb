import { RouteTiles } from '#lib/map/adapters/route-tiles.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { serveTiles, source } from './tile-worker.ts';

const tiles = new RouteTiles(source, inflateRaw, () => source.archive('routes'));
serveTiles('routes', async (tile, signal) => {
	const result = await tiles.tile(tile, signal);
	return { ...result, data: result.data.slice().buffer };
});
