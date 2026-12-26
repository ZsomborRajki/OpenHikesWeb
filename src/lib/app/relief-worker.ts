import { groundPixels } from '#lib/map/relief/ground-image.ts';
import { ReliefTiles } from '#lib/elevation/relief/relief-tiles.ts';
import { reliefImage } from '#lib/map/adapters/relief-image.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { serveTiles, source } from './tile-worker.ts';

const tiles = new ReliefTiles({ squares: source, inflate: inflateRaw }, () =>
	source.archive('elevation')
);
serveTiles('elevation', async (tile, signal, dark, feet, ground) => {
	const { grid, partial, archive } = await tiles.tile(tile, signal);
	if (ground && grid) {
		const pixels = groundPixels(grid);
		if (!pixels) return { partial, archive };
		return { partial, archive, data: await createImageBitmap(new ImageData(pixels, grid.side)) };
	}
	return grid
		? { partial, archive, data: await reliefImage(grid, dark, feet) }
		: { partial, archive };
});
