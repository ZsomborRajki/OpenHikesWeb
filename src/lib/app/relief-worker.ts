import { ReliefTiles } from '#lib/elevation/relief/relief-tiles.ts';
import { reliefImage } from '#lib/map/adapters/relief-image.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { serveTiles, source } from './tile-worker.ts';

const tiles = new ReliefTiles({ squares: source, inflate: inflateRaw }, () =>
	source.archive('elevation')
);
serveTiles(async (tile, signal, dark, feet) => {
	const { grid, partial, archive } = await tiles.tile(tile, signal);
	return grid
		? { partial, archive, data: await reliefImage(grid, dark, feet) }
		: { partial, archive };
});
