import type { Bounds } from '#lib/general/geodesy.ts';
import type { MapLine, MapMarker } from './map-surface.ts';

/** Everything one screen puts on the map. */
export interface MapContent {
	readonly lines: readonly MapLine[];
	readonly markers: readonly MapMarker[];
	/**
	 * What the camera should take in, or `null` to leave it where it is. The
	 * camera moves when it is handed other bounds than it last framed, so a
	 * screen that hands over the same bounds through its updates frames once:
	 * a hike whose line changes color stays where the reader moved the map.
	 */
	readonly frame: Bounds | null;
}

export const EMPTY_MAP_CONTENT: MapContent = { lines: [], markers: [], frame: null };
