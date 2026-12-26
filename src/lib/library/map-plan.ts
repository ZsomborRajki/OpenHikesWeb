import { isRepresentable, longitudeNear } from '#lib/general/geodesy.ts';
import { placeOf, postsAround, postsOf, squareTile } from '#lib/elevation/elevation-square-grid.ts';
import type { RoutePoint } from '#lib/hikes/route.ts';
import { squaresFor } from '#lib/map/routes/route-grid.ts';
import {
	MAP_ZOOM,
	archivesIn,
	squareListingIn,
	squarePath,
	type SquareTile,
	type SquareSet
} from '#lib/tiles/tile-manifest.ts';

const side = 2 ** MAP_ZOOM;
const maxFiles = 512;
interface Cell {
	x: number;
	y: number;
}

function project({ latitude, longitude }: RoutePoint) {
	const x = (longitude + 180) / 360;
	const y = (1 - Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI) / 2;
	return { x: x * side, y: Math.max(0, Math.min(side - Number.EPSILON * side, y * side)) };
}

function elevation(point: RoutePoint, add: (tile: SquareTile) => void) {
	const around = postsAround(point);
	if (around) for (const post of postsOf(around)) add(squareTile(placeOf(post).square));
}

// Walk in projected space at most half a tile per sample. Include the
// neighbors too, covering corners a sample either side might miss.
function corridor(line: readonly RoutePoint[], addElevation: (tile: SquareTile) => void) {
	if (!line.length || line.length > 100000) throw new Error('size');
	const centers = new Map<number, Cell>();
	let previous: Cell | undefined;
	let budget = 250000;
	for (const point of line) {
		if (!isRepresentable(point)) throw new Error('size');
		const end = project(point);
		const start = (point.startsSegment ? undefined : previous) ?? end;
		const dx = (longitudeNear((end.x / side) * 360, (start.x / side) * 360) / 360) * side - start.x;
		const dy = end.y - start.y;
		const steps = Math.max(1, Math.ceil(2 * Math.max(Math.abs(dx), Math.abs(dy))));
		budget -= steps;
		if (budget < 0 || steps > maxFiles) throw new Error('size');
		for (let i = 1; i <= steps; i++) {
			const x = (Math.floor(start.x + (dx * i) / steps) + side) % side;
			const y = Math.floor(start.y + (dy * i) / steps);
			centers.set(x + y * side, { x, y });
			if (centers.size > maxFiles) throw new Error('size');
			if (i < steps)
				elevation(
					{
						longitude: ((start.x + (dx * i) / steps) / side) * 360 - 180,
						latitude:
							(Math.atan(Math.sinh(Math.PI * (1 - (2 * (start.y + (dy * i) / steps)) / side))) *
								180) /
							Math.PI
					},
					addElevation
				);
		}
		elevation(point, addElevation);

		previous = end;
	}
	return centers;
}

function cover(cell: Cell, zoom: number, visit: (tile: SquareTile) => void) {
	const scale = 2 ** (MAP_ZOOM - zoom);
	const count = 2 ** zoom;
	const margin = zoom >= 10 ? 1 : 0;
	const row = Math.floor(cell.y / scale);
	const column = Math.floor(cell.x / scale);
	for (let y = Math.max(0, row - margin); y <= Math.min(count - 1, row + margin); y++) {
		for (let x = column - margin; x <= column + margin; x++)
			visit({ zoom, x: (x + count) % count, y });
	}
}

export function mapPlan(manifest: unknown, line: readonly RoutePoint[]) {
	const map = archivesIn(manifest);
	const squares = squareListingIn(manifest);
	if (!map || !squares) throw new Error('manifest');
	const paths = new Set<string>();
	function add(path: string) {
		paths.add(path);
		if (paths.size > maxFiles) throw new Error('size');
	}
	const square = (set: SquareSet, tile: SquareTile) => {
		const path = squarePath(squares, set, tile);
		if (!path) throw new Error('manifest');
		add(path);
	};
	const centers = corridor(line, (tile) => square('elevation', tile));
	for (const center of centers.values()) {
		for (let zoom = 0; zoom <= MAP_ZOOM; zoom++) {
			cover(center, zoom, (tile) => {
				const suffix = [zoom, tile.x, tile.y].join('/') + '.mvt';
				if (zoom === 12) square('routing', tile);
				if (squares.archives.has('routes'))
					for (const route of squaresFor(tile)) square('routes', route);
				if (zoom > map.basemap.maximumZoom) return;
				const base = map.basemap.name + '/' + suffix;
				if (paths.has(base)) return;
				add(base);
				if (map.extras && zoom >= map.extras.minimumZoom) add(map.extras.name + '/' + suffix);
			});
		}
	}
	return [...paths];
}
