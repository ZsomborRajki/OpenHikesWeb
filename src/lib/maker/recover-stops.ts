import type { Coordinate } from '#lib/general/geodesy.ts';
import { area } from '#lib/general/name-square.ts';
import { samePosition, stopSearch, type Pause, type Search } from '#lib/places/place-search.ts';
import type { Found } from '#lib/places/place-library.ts';
import type { Place } from '#lib/trails/name-search.ts';
import { searchedStop, type Recovered, type StopChoice } from './stop-places.ts';

interface Sources {
	readonly read: (search: Search) => Promise<Found>;
	readonly names: (square: string) => Promise<readonly Place[]>;
	readonly pause: Pause;
	readonly signal: AbortSignal;
}

// Only the cell token leaves the browser. At a quarter-degree boundary
// rounding into the fragment can carry a point from the previous cell.
function squares(points: readonly Coordinate[]) {
	const ids = new Set<string>();
	for (const [dy, dx] of [
		[0, 0],
		[0, -1],
		[-1, 0],
		[-1, -1]
	] as const) {
		for (const { latitude, longitude } of points) {
			ids.add(area(latitude + dy * 0.0000005, longitude + dx * 0.0000005, 4));
		}
	}
	return [...ids];
}

async function match(
	rows: readonly Place[],
	remaining: readonly Coordinate[],
	places: StopChoice[],
	pause: Pause
) {
	for (const row of rows) {
		const turn = pause();
		if (turn) await turn;
		if (remaining.some((p) => samePosition(p, row))) places.push(searchedStop(row));
	}
}

// Limit work even for a deliberately scattered 500-stop link.
const MAX_LOOKUPS = 16;
export async function recoverStops(
	points: readonly Coordinate[],
	sources: Sources
): Promise<Recovered> {
	const search = stopSearch(points);
	const places: StopChoice[] = [];
	let partial = search.partial;
	try {
		const result = await sources.read(search);
		partial ||= result.partial;
		for (const { place } of result.rows)
			places.push({
				latitude: place.latitude,
				longitude: place.longitude,
				name: place.name,
				...(place.fallback ? { fallback: place.fallback } : {}),
				symbol: place.kind.symbol
			});
	} catch {
		partial = true;
	}
	const missing = (point: Coordinate) => !places.some((place) => samePosition(point, place));
	let remaining = points.filter(missing);
	const ids = squares(remaining);
	partial ||= ids.length > MAX_LOOKUPS;
	for (const id of ids.slice(0, MAX_LOOKUPS)) {
		if (remaining.length === 0) break;
		if (sources.signal.aborted) return { places, partial: true };
		try {
			await match(await sources.names(id), remaining, places, sources.pause);
			remaining = remaining.filter(missing);
		} catch {
			partial = true;
		}
	}
	return { places, partial: partial && remaining.length > 0 };
}
