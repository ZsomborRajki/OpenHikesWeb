import type { SquareSource } from '#lib/tiles/square-source.ts';
import { PackedFileError, type Inflate } from '#lib/tiles/packed-bytes.ts';
import { decodePlaces, type Place } from './place-square.ts';
import type { Measure, Search } from './place-search.ts';

export interface Row extends Measure {
	readonly place: Place;
}
export interface Found {
	readonly rows: readonly Row[];
	readonly partial: boolean;
}

// One build for every square, one row per element even when a hut
// straddles a degree boundary. Keep useful answers beside a failure.
export async function readPlaces(
	search: Search,
	source: SquareSource,
	inflate: Inflate,
	signal: AbortSignal
): Promise<Found> {
	const answers = await source.squares('places', search.tiles, signal);
	const rows = new Map<string, Row>();
	let partial = false;
	for (const answer of answers) {
		signal.throwIfAborted();
		if (answer.status === 'unavailable') partial = true;
		if (answer.status !== 'found') continue;
		try {
			const places = await decodePlaces(answer.file, inflate);
			signal.throwIfAborted();
			for (const place of places) {
				const measurement = search.measure(place);
				if (measurement) rows.set(place.id, { place, ...measurement });
			}
		} catch (error) {
			if (!(error instanceof PackedFileError)) throw error;
			partial = true;
		}
	}
	return { rows: [...rows.values()].sort((a, b) => a.meters - b.meters), partial };
}
