// LibraryTotalsSweep reads the line's clock, never the day written on
// the hike. A shared link has relative seconds only. A reversed GPX has
// no recording's private walk to supply a replacement clock.
import { durationSeconds, movingSeconds, lineHeights } from '#lib/editor/edited-figures.ts';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import type { LibraryHike } from '../hike-library.ts';

function clock(line: Pick<LibraryHike, 'route' | 'startsAt'>) {
	const { route, startsAt } = line;
	if (startsAt === null) return null;
	const duration = durationSeconds(route);
	const first = route.find((p) => p.seconds !== undefined)?.seconds;
	if (duration === null || first === undefined) return null;
	const start = startsAt + first * 1000;
	if (!Number.isFinite(new Date(start).getTime())) return null;
	return { start, moving: Math.min(movingSeconds(route), duration) || duration };
}

export function outing(
	hike: Pick<LibraryHike, 'source' | 'route' | 'startsAt' | 'figures' | 'original'>
) {
	if (hike.source.kind === 'trail') return null;
	const time = clock(hike) ?? (hike.original?.recorded ? clock(hike.original) : null);
	if (!time) return null;
	const heights = lineHeights(hike.route);
	return {
		...time,
		distance: hike.figures.distanceMeters ?? routeLengthMeters(hike.route),
		// Legacy heights can be finite individually and overflow in sum.
		climb: heights.hasChange && Number.isFinite(heights.gainMeters) ? heights.gainMeters : null,
		highest: heights.maximumMeters
	};
}
