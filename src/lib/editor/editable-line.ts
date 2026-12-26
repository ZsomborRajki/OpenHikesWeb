//
// What the editor opens: a hike's line, and what goes into a file of it
// beside the line. A shared hike's, read from its link, or a GPX file's,
// dropped onto the page. A link's hike brings the figures the app worked out
// for it; a file's has none of its own, and is measured.
//

import { boundedTitle } from '#lib/general/bounded-text.ts';
import type { GpxLine, GpxPlace } from '#lib/hikes/gpx/gpx-reader.ts';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import type { SharedHike } from '#lib/hikes/share-document.ts';
import type { EditPoint } from './edit-point.ts';
import type { DistanceBasis, HikeFigures } from './edited-figures.ts';

export interface EditableLine {
	readonly title: string;
	/** Before falling back to the file name for display. */
	readonly trackIndex?: number;
	readonly trackName?: string | null;
	readonly unnamed?: true;
	readonly notes: string | null;
	/** Two points or more. */
	readonly route: readonly EditPoint[];
	readonly places: readonly GpxPlace[];
	/** The app's own figures for the line, as a link's document carries them; `null` for a file. */
	readonly figures: HikeFigures | null;
	/** The line's color, "#RRGGBB", or `null` for a file, which has none. */
	readonly tint: string | null;
	/**
	 * The time the route's seconds count from, in milliseconds since 1970: a
	 * file's, which its GPX is written with again. `null` for a shared hike,
	 * whose document carries no time of day, and for a file with no times.
	 */
	readonly startsAt: number | null;
}

/** What a file is called when neither it nor its track names it. */
const UNNAMED = 'Hike';

/** A shared hike, to edit. */
export function lineOfHike(hike: SharedHike): EditableLine {
	const { title, notes, route, places, figures, tint } = hike;
	return { title, notes, route, places, figures, tint, startsAt: null };
}

// A file picker supplies a basename. Keep the same boundary for dropped
// files and other sources, before the name can become a title or a source.
export function localFileName(path: string): string {
	const name = path.split(/[\\/]/).at(-1)?.trim() ?? '';
	return name.length ? name : 'Hike.gpx';
}

/** A line of a GPX file called `fileName`, to edit: named by its track, its file, or the file's name. */
export function lineOfGpx(line: GpxLine, fileName: string): EditableLine {
	const stem = boundedTitle(fileName.replace(/\.gpx$/i, ''));
	return {
		title: line.name ?? stem ?? UNNAMED,
		trackName: line.name,
		...(line.trackIndex === undefined ? {} : { trackIndex: line.trackIndex }),
		...(line.name === null && stem === null ? { unnamed: true } : {}),
		notes: line.notes,
		route: line.route,
		places: line.places,
		figures: null,
		tint: null,
		startsAt: line.startsAt
	};
}

/** What an edit of `line` measures its distance against: the hike's own, and its line's length. */
export function distanceBasis(line: EditableLine): DistanceBasis {
	const lineLengthMeters = routeLengthMeters(line.route);
	return { hikeDistanceMeters: line.figures?.distanceMeters ?? lineLengthMeters, lineLengthMeters };
}
