//
// Which of the graph's ways are trails, and what each road that joins two
// costs, as the iOS app has them (TrailGraphHighway.swift).
//
// The routing archive holds trails and the roads between them. What a hiker
// walked is asked of the trails alone: a breakdown of a walk in a valley is
// not about the lane beside the path. How a hiker gets from here to there is
// asked of both, the roads costed higher so a path is taken wherever one goes.
//

/** What a hiker follows (TrailGraphHighway.swift:30-33). */
const TRAILS: ReadonlySet<string> = new Set([
	'path',
	'footway',
	'track',
	'bridleway',
	'steps',
	'cycleway',
	'via_ferrata'
]);

/**
 * How much dearer a meter of each road is than a meter of trail
 * (TrailGraphHighway.swift:44-65). Motorways and trunk roads are not in the
 * archive at all.
 */
const CONNECTOR_COSTS: ReadonlyMap<string, number> = new Map([
	['pedestrian', 1],
	['living_street', 1.2],
	['service', 1.2],
	['residential', 1.5],
	['unclassified', 1.5],
	['road', 1.5],
	['tertiary', 2],
	['tertiary_link', 2],
	['secondary', 3],
	['secondary_link', 3],
	['primary', 4],
	['primary_link', 4]
]);

/** Whether a way of `highway` is a trail. */
export function isTrail(highway: string): boolean {
	return TRAILS.has(highway);
}

/** What a meter of a way of `highway` costs a route, against a meter of trail. Anything else costs 1. */
export function walkingCost(highway: string): number {
	return CONNECTOR_COSTS.get(highway) ?? 1;
}
