//
// What changed between the markers a map shows and the ones it is handed,
// by id: which to add, which to move or relabel where they stand, and which
// to take away.
//
// A map that drew every marker again whenever any changed would take a stop
// out from under the pointer dragging it whenever a leg landed, and the
// focus off a stop being moved by the arrow keys. Both maps keep each marker
// by its id instead, and change only what changed.
//

import type { MapMarker } from './map-surface.ts';

export interface MarkerChanges {
	/** New ids, and markers that became draggable or stopped being: a button is not a picture. */
	readonly added: readonly MapMarker[];
	/** Ids shown already, now somewhere else or saying something else. */
	readonly changed: readonly MapMarker[];
	/** The ids of the markers to take away. */
	readonly removed: readonly string[];
}

/** What turns `shown` into `next`. Ids are unique within each. */
export function markerChanges(
	shown: readonly MapMarker[],
	next: readonly MapMarker[]
): MarkerChanges {
	const before = new Map(shown.map((marker) => [marker.id, marker]));
	const after = new Set(next.map((marker) => marker.id));
	const added: MapMarker[] = [];
	const changed: MapMarker[] = [];
	const removed = shown.filter((marker) => !after.has(marker.id)).map((marker) => marker.id);
	for (const marker of next) {
		const old = before.get(marker.id);
		if (old === undefined) {
			added.push(marker);
		} else if (
			old.draggable !== marker.draggable ||
			Boolean(old.action) !== Boolean(marker.action)
		) {
			removed.push(marker.id);
			added.push(marker);
		} else if (!isSameMarker(old, marker)) {
			changed.push(marker);
		}
	}
	return { added, changed, removed };
}

function isSameMarker(first: MapMarker, second: MapMarker): boolean {
	return (
		first.coordinate.latitude === second.coordinate.latitude &&
		first.coordinate.longitude === second.coordinate.longitude &&
		first.action === second.action &&
		first.role === second.role &&
		first.label === second.label &&
		first.symbol === second.symbol &&
		first.glyph === second.glyph
	);
}
