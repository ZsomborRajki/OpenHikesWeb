//
// What a hike's line is colored by, and the stretches that coloring draws:
// the iOS app's `RouteColoring` (OpenHikes/Map/RouteShading.swift).
//
// The map and the elevation chart draw the same stretches, measured once by
// whoever shows both: a stretch drawn red on the map is the red on the chart
// beneath it.
//

import { boundsOf, continuousLongitudes, longitudeNear } from '#lib/general/geodesy.ts';
import type { RouteShade } from '#lib/map/route-shade.ts';
import type { TrailAnalysis } from '#lib/routing/trail-breakdown.ts';
import type { SacGrade } from '#lib/routing/trail-categories.ts';
import type { TrailMeasurement } from './hike-trail.ts';
import type { RoutePoint } from './route.ts';
import { steepnessRuns } from './route-steepness.ts';
import type { ShadedRun } from './shaded-run.ts';

/**
 * What the line is colored by: the OpenStreetMap difficulty grade of the
 * trail under each stretch, how steep each stretch is, or nothing at all,
 * which the control calls “None”. The app's raw values.
 */
export type RouteColoring = 'difficulty' | 'elevation' | 'off';

/**
 * What the line shows of the coloring chosen: its colors, colors still on
 * their way, or none, because the hike has nothing to color it by.
 */
export type ColoringOutcome = 'colored' | 'finding' | 'uncolored';

/**
 * Where each SAC grade sits on the route scale, one step a grade, so the six
 * grades are the six shades (HikeDifficultySection.swift:22-32). Unknown and
 * unmapped have no place on a scale of how hard something is.
 */
const GRADE_SHADES: Readonly<Record<SacGrade, RouteShade>> = {
	hiking: 'easiest',
	mountain_hiking: 'easy',
	demanding_mountain_hiking: 'moderate',
	alpine_hiking: 'hard',
	demanding_alpine_hiking: 'harder',
	difficult_alpine_hiking: 'hardest'
};

/** The step of the scale a stretch of `grade` is drawn in. */
export function gradeShade(grade: SacGrade): RouteShade {
	return GRADE_SHADES[grade];
}

/**
 * The stretches `route` is colored in by `coloring`, in route order, none
 * when it is colored by nothing or has nothing to color by. By difficulty,
 * they are `trail`'s graded stretches, none until it is measured, and the
 * line keeps its own color wherever no grade is mapped. Drawn with
 * continuous longitudes, as the map draws the line they lie on.
 */
export function shadedRuns(
	route: readonly RoutePoint[],
	coloring: RouteColoring,
	trail: TrailAnalysis | null
): ShadedRun[] {
	if (coloring === 'elevation') return steepnessRuns(continuousLongitudes(route));
	if (coloring === 'off' || trail === null) return [];
	return gradedRuns(trail, route);
}

/**
 * `trail`'s graded stretches, each moved by whole turns of longitude onto
 * the line as the map draws it. The trail was measured on the line as the
 * document has it, which a hike across the antimeridian leaves at its edge.
 */
function gradedRuns(trail: TrailAnalysis, route: readonly RoutePoint[]): ShadedRun[] {
	const bounds = boundsOf(continuousLongitudes(route));
	const middle = bounds === null ? 0 : (bounds.west + bounds.east) / 2;
	return trail.difficultyRuns.map(({ category, coordinates, meters }) => ({
		shade: gradeShade(category),
		coordinates: coordinates.map(({ latitude, longitude }) => ({
			latitude,
			longitude: longitudeNear(longitude, middle)
		})),
		startMeters: meters.start,
		endMeters: meters.end
	}));
}

/** What the line shows of `coloring`, given the `runs` it is drawn in and where `trail` stands. */
export function coloringOutcome(
	coloring: RouteColoring,
	runs: readonly ShadedRun[],
	trail: TrailMeasurement
): ColoringOutcome {
	if (runs.length > 0) return 'colored';
	return coloring === 'difficulty' && trail.status === 'measuring' ? 'finding' : 'uncolored';
}
