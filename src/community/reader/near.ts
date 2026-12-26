import { distanceMeters, EARTH_RADIUS_METERS, type Coordinate } from '#lib/general/geodesy.ts';
import { rows, type Catalog } from '../mirror/catalog.ts';
import type { Page } from './page.ts';

const degrees = 180 / Math.PI;
const cell = (value: number, offset: number) =>
	Math.max(0, Math.min(offset * 4 - 1, Math.floor((value + offset) * 2)));

function columns({ latitude, longitude }: Coordinate, angle: number) {
	if (Math.abs(latitude) + angle >= 90) return [[0, 719] as const];
	const half =
		degrees * Math.asin(Math.min(1, Math.sin(angle / degrees) / Math.cos(latitude / degrees)));
	const west = longitude - half,
		east = longitude + half;
	const range = (from: number, to: number) => [cell(from, 180), cell(to, 180)] as const;
	if (west <= -180) return [range(-180, east), range(west + 360, 180)];
	if (east >= 180) return [range(-180, east - 360), range(west, 180)];
	return [range(west, east)];
}

function* ranges(center: Coordinate, radius: number) {
	// Expand the box by less than a micrometer so rounding cannot drop a
	// boundary cell. The distance test below uses the exact requested radius.
	const angle = (radius / EARTH_RADIUS_METERS) * degrees + 1e-12;
	const bands = columns(center, angle);
	for (
		let row = cell(center.latitude - angle, 90);
		row <= cell(center.latitude + angle, 90);
		row++
	) {
		for (const [left, right] of bands) yield [720 * row + left, 720 * row + right] as const;
	}
}

interface Start extends Coordinate {
	id: string;
	generation: string;
	cell: number;
	search_id: number;
}

// Separate the unfinished cell so the index can seek straight to its
// next rowid even if every start in the database occupies that cell.
const starts = `SELECT cell,search_id,id,generation,latitude,longitude
 FROM hikes INDEXED BY hikes_by_cell WHERE (verified_until IS NULL OR verified_until>unixepoch())`;

// Only the indexed coordinates, ids and generation are read. Keep enough
// starts in one batch for a 100,000-start search to fit 50 statements.
const batchSize = 3072;
async function* candidates(db: Catalog, center: Coordinate, radius: number) {
	for (const [low, high] of ranges(center, radius)) {
		let first = low,
			previous = 0;
		for (;;) {
			const batch: Start[] = await rows<Start>(
				db,
				`${starts} AND cell=? AND search_id>?
 UNION ALL ${starts} AND cell>? AND cell<=?
 ORDER BY cell,search_id LIMIT ${String(batchSize)}`,
				first,
				previous,
				first,
				high
			);
			yield batch;
			const last = batch[batchSize - 1];
			if (!last) break;
			first = last.cell;
			previous = last.search_id;
		}
	}
}

interface Rank {
	order: number;
	id: string;
}
function compare(a: Rank, b: Rank) {
	return a.order - b.order || (a.id === b.id ? 0 : a.id < b.id ? -1 : 1);
}

// Keep only a page of winners between batches. Full titles and credits
// are fetched for that page only, checked against their generation.
export async function closest(db: Catalog, center: Coordinate, radius: number, p: Page) {
	let best: (Rank & { generation: string })[] = [];
	for await (const batch of candidates(db, center, radius)) {
		for (const start of batch) {
			const order = distanceMeters(center, start);
			const rank = { order, id: start.id, generation: start.generation };
			if (order <= radius && (!p.after || compare(rank, p.after) > 0)) best.push(rank);
		}
		best.sort(compare);
		best = best.slice(0, p.limit + 1);
	}
	return best;
}
