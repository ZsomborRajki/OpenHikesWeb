import type { LibraryHike } from './hike-library.ts';

export function editedHike(
	hike: LibraryHike,
	route: LibraryHike['route'],
	figures: LibraryHike['figures']
): LibraryHike {
	const { kind, recorded, startsAt, analysis } = hike;
	const original = hike.original ?? {
		kind,
		recorded,
		startsAt,
		analysis,
		route: hike.route,
		figures: hike.figures
	};
	const timed = route.some((point) => point.seconds !== undefined);
	return {
		...hike,
		original,
		route,
		figures,
		analysis: null,
		startsAt: timed ? startsAt : null,
		kind: timed ? kind : 'trail',
		recorded: timed && recorded
	};
}

export function revertedHike({ original, ...hike }: LibraryHike): LibraryHike {
	return { ...hike, ...original };
}
