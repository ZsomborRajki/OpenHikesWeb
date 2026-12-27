import { fill, type Catalog } from '#lib/general/catalog.ts';
//
// What a stop says in words, in its row: its heading, and the line under it.
// The iOS app's `TrailStopLine`.
//
// The row leads with the pin's number, so the words need not repeat it. What
// the second line has room for instead is what tells one stop from the next
// however alike their names: how high it stands and how far along it is. An
// end keeps its word there, because Start and Destination are facts about
// the route that a number does not state.
//
// A stop along the way that nothing names often has a height once the
// squares answer, and "Point at 1,420 m" tells it from the stop before it
// where "Stop 3" beside "Stop 2" did not. An unnamed end is its role, which
// says more than its height, and carries the height underneath.
//

import type { Measurements } from '#lib/general/formatting.ts';
import { roleTitle, type StopRole, type TrailStop } from './trail-draft.ts';

/** The stop's name, a height for a stop along the way nothing has named, or its role. */
export function stopHeading(
	t: Catalog,
	stop: TrailStop,
	role: StopRole,
	format: Measurements
): string {
	if (stop.fallback) return t[stop.fallback];
	if (stop.name !== '') return stop.name;
	const height = headingHeight(stop, role);
	if (height !== null) return fill(t.pointAt, { height: format.elevation(height) });
	return roleTitle(t, role);
}

/**
 * The line under the heading, its parts joined by " · ", or `null` for
 * nothing to add: the end's role where the heading is something else, the
 * height where the heading has not said it, and how far along the line the
 * stop is.
 */
export function stopDetail(
	t: Catalog,
	stop: TrailStop,
	role: StopRole,
	alongMeters: number,
	format: Measurements
): string | null {
	const title = roleTitle(t, role);
	const saysRole = role.kind !== 'stop' && stopHeading(t, stop, role, format) !== title;
	const height = headingHeight(stop, role) === null ? stop.heightMeters : null;
	const parts = [
		saysRole ? title : null,
		height === null ? null : format.elevation(height),
		alongMeters > 0 ? format.roadDistance(alongMeters) : null
	].filter((part) => part !== null);
	return parts.length === 0 ? null : parts.join(' · ');
}

/** The height a heading is made of: a stop along the way with no name. */
function headingHeight(stop: TrailStop, role: StopRole): number | null {
	return stop.name === '' && role.kind === 'stop' ? stop.heightMeters : null;
}
