import type { LibraryHike } from './hike-library.ts';

export function editedHike(
	hike: LibraryHike,
	route: LibraryHike['route'],
	figures: LibraryHike['figures'],
	preservesUntimedWalk: boolean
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
	const keep = timed || (kind === 'walk' && preservesUntimedWalk);
	return {
		...hike,
		original,
		route,
		figures,
		analysis: null,
		startsAt: timed ? startsAt : null,
		kind: keep ? kind : 'trail',
		recorded: keep && recorded
	};
}

export function revertedHike({ original, ...hike }: LibraryHike): LibraryHike {
	return { ...hike, ...original };
}
