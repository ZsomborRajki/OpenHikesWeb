//
// The map, as the rest of the app is allowed to know it.
//
// A port, and an imperative one on purpose, as the iOS app keeps MapKit
// behind `MapView.Coordinator`: the engine is told what changed and redraws
// that, so nothing reactive sits between a scrub and the dot it moves.
// `scene-sync.svelte.ts` is the only caller.
//
// `SketchMapSurface` implements it without any map at all, for the suites
// and for a browser that cannot draw one.
//

import type { Bounds, Coordinate } from '#lib/general/geodesy.ts';
import type { RouteShade } from './route-shade.ts';

/** A stretch of a line drawn in one step of the route scale, over the line's own color. */
export interface ShadedStretch {
	readonly shade: RouteShade;
	/**
	 * Unbroken, and two points at least. A stretch that starts where the one
	 * before it ends shares that point with it, and the color fades from one
	 * to the other there; one that does not is drawn apart from it.
	 */
	readonly coordinates: readonly Coordinate[];
}

export interface MapLine {
	readonly id: string;
	/** The line's unbroken pieces. Nothing is drawn from one to the next. */
	readonly pieces: readonly (readonly Coordinate[])[];
	/** "#RRGGBB": the hiker's own color for the line, which is data, not a design token. */
	readonly color: string;
	/**
	 * Drawn over the line in route order, in the scale's token colors, and
	 * edged in dark rather than white so the scale's yellow and green read on
	 * the map. Empty for a line drawn in `color` alone.
	 */
	readonly stretches: readonly ShadedStretch[];
}

/** What a pin stands for, which decides how it is drawn. */
type MarkerRole = 'start' | 'finish' | 'place';

export interface MapMarker {
	readonly id: string;
	readonly coordinate: Coordinate;
	readonly role: MarkerRole;
	/** What the pin is, for someone who cannot see it: "Start", "Kühroint". */
	readonly label: string;
	/** The kind of place a pin marks, such as "shelter", for an adapter that draws one. */
	readonly symbol: string | null;
}

/** The edges of the map that something else covers, in pixels. */
export interface Insets {
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
	readonly left: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

export interface MapSurface {
	/** Replaces every line. Later lines are drawn over earlier ones. */
	setLines(lines: readonly MapLine[]): void;
	/** Replaces every marker. */
	setMarkers(markers: readonly MapMarker[]): void;
	/** Moves the highlight dot, or takes it away. */
	setHighlight(coordinate: Coordinate | null): void;
	/**
	 * Says which edges are covered, so the map keeps its subject clear of
	 * them: a map still showing its last frame takes it again inside them.
	 */
	setInsets(insets: Insets): void;
	/** Moves the camera to show all of `bounds`. */
	frame(bounds: Bounds): void;
	/** Takes the map out of the page. The surface is not used again. */
	destroy(): void;
}

/**
 * Starts a map inside `container`. Resolves once the map can be drawn on, and
 * rejects when it cannot start.
 */
export type MapSurfaceFactory = (container: HTMLElement) => Promise<MapSurface>;
