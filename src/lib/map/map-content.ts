import type { Bounds } from '#lib/general/geodesy.ts';
import {
	NO_INTERACTION,
	type MapInteraction,
	type MapLine,
	type MapPosition,
	type MapMarker
} from './map-surface.ts';

/** Everything one screen puts on the map. */
export interface MapContent {
	readonly lines: readonly MapLine[];
	readonly markers: readonly MapMarker[];
	/** A drag belongs to one edit. A different edit cancels it even if the same marker survives. */
	readonly dragOrigin?: object;
	/**
	 * What the camera should take in, or `null` to leave it where it is. The
	 * camera moves when it is handed other bounds than it last framed, so a
	 * screen that hands over the same bounds through its updates frames once:
	 * a hike whose line changes color stays where the reader moved the map.
	 */
	readonly frame: Bounds | null;
	/** Keep this view’s camera after positioning it and when a fragment temporarily replaces it. */
	readonly view?: object;
	/** Separate pans on repeated visits to the same view. */
	readonly visit?: object;
	/** Opening position for a view without a saved camera. */
	readonly position?: MapPosition | undefined;
	/** One camera request, independent of the screen’s opening frame. */
	readonly focus?: Bounds | null | undefined;
	/** Temporarily frame one subject, restoring the reader's view on return. */
	readonly preview?: Bounds | null;
	/** What a press, a press on a line and a marker moved are reported to, while this is shown. */
	readonly interaction: MapInteraction;
}

export const EMPTY_MAP_CONTENT: MapContent = {
	lines: [],
	markers: [],
	frame: null,
	interaction: NO_INTERACTION
};
