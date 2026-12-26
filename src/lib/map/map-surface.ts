import type { Catalog } from '#lib/general/catalog.ts';
//
// The map, as the rest of the app is allowed to know it.
//
// A port, and an imperative one on purpose, as the iOS app keeps MapKit
// behind `MapView.Coordinator`: the engine is told what changed and redraws
// that, so nothing reactive sits between a scrub and the dot it moves.
// `scene-sync.svelte.ts` carries the scene, and MapControls moves the camera.
//
// `SketchMapSurface` implements it without any map at all, for the suites
// and for a browser that cannot draw one.
//
// What comes back is as plain: a press on bare map, a press on a line, a
// marker taken in hand, let go somewhere new, or stepped along its line by a
// key, each reported once, through the callbacks the screen on show handed
// over with its content. A drag is the engine's own until it ends, so a stop
// following a pointer runs nothing but the engine. A pin let go stands where
// its marker does once the drop is reported: the screen moves the marker
// there, or somewhere near, or leaves it where it was, and the pin follows.
//

import type { Bounds, Coordinate } from '#lib/general/geodesy.ts';
import type { MapStyle } from './map-style.ts';
import type { MarkedRoute } from './routes/route-square.ts';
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

/**
 * What a line is to the map:
 * - `route`: a route, in its color and its pattern, edged.
 * - `alternative`: a way a route could take instead, drawn wide and faint
 *   under every route, as the iOS app draws one.
 * - `removed`: what an edit cuts off a route, gray and unedged under it,
 *   as the app grays a cut-off end.
 * - `picked`: the stretch of a route an edit works on, in the app's orange
 *   dashes over it.
 */
type LineRole = 'route' | 'alternative' | 'removed' | 'picked';

/**
 * How a line is stroked: whole, or in the iOS app's long dashes for a leg no
 * path could be found for, or its short ones for a leg still being routed.
 */
type LinePattern = 'solid' | 'longDashes' | 'shortDashes';

export interface MapLine {
	readonly id: string;
	/** The line's unbroken pieces. Nothing is drawn from one to the next. */
	readonly pieces: readonly (readonly Coordinate[])[];
	/**
	 * "#RRGGBB": the hiker's own color for the line, which is data, not a
	 * design token. `null` for a line in the design's color for its role:
	 * `--route-color`, `--route-alternative-color`, `--route-removed-color`
	 * or `--route-picked-color`, resolved against the map's appearance.
	 */
	readonly color: string | null;
	readonly role: LineRole;
	readonly pattern: LinePattern;
	/**
	 * Drawn over the line in route order, in the scale's token colors.
	 * Empty for a line drawn in `color` alone.
	 */
	readonly stretches: readonly ShadedStretch[];
	/** Whether a press on it is reported, through `MapInteraction.onLinePress`. */
	readonly pressable: boolean;
	/** The line singled out by a row under the pointer or keyboard focus. */
	readonly emphasized?: boolean;
}

/**
 * What a pin stands for, which decides how it is drawn: a handle is an end
 * of what an edit keeps, and a via the spot a route is pulled through. A
 * handle that can be moved is stepped along its line by the arrow keys
 * (`onMarkerStep`), as a slider is, rather than moved across the map: a
 * handle only ever stands on its line.
 */
type MarkerRole = 'start' | 'finish' | 'place' | 'stop' | 'handle' | 'via';

export interface MapMarker {
	/** A button opening a place card or a numbered photograph. */
	readonly action?: {
		readonly icon?: string;
		readonly current?: boolean;
		readonly open: () => void;
	};
	/** Unique among the markers shown: a marker is kept by it, and moved rather than drawn again. */
	readonly id: string;
	readonly coordinate: Coordinate;
	readonly role: MarkerRole;
	/** What the pin is, for someone who cannot see it: "Start", "Kühroint", "Stop 2". */
	readonly label: string;
	/** The kind of place a pin marks, such as "shelter", for an adapter that draws one. */
	readonly symbol: string | null;
	/** A character or two written on the pin: a stop's number. */
	readonly glyph: string | null;
	/**
	 * Whether it can be dragged, or moved by the arrow keys, somewhere new:
	 * a button rather than a picture, reported through `onMarkerMove`, or a
	 * handle's keys through `onMarkerStep`.
	 */
	readonly draggable: boolean;
}

/** Where a press met a line: the point on it nearest the press, and the segment that point is on. */
export interface LinePoint {
	readonly lineId: string;
	readonly coordinate: Coordinate;
	readonly pieceIndex: number;
	/** The index, in its piece, of the segment's first point. */
	readonly segmentIndex: number;
}

/** Which way an arrow key steps a handle along its line: on, with Right or Up, or back, with Left or Down. */
export type MarkerStep = 1 | -1;

/**
 * What the map reports, each once, as it happens. A `null` reports nothing,
 * and the map takes no press for it: a screen that only shows a hike hands
 * over `NO_INTERACTION`.
 */
export interface MapInteraction {
	readonly onDraw?: (points: readonly Coordinate[], reach: number) => void;
	/**
	 * A click on bare map, or Enter on the map, which presses the middle of
	 * what is uncovered as a click there would.
	 */
	readonly onMapPress: ((at: Coordinate) => void) | null;
	/**
	 * A click on, or within a few pixels of, a pressable line, or Enter with
	 * one there under the middle of what is uncovered: where it met the line,
	 * and where the press itself was. Never a press on the map too.
	 */
	readonly onLinePress: ((line: LinePoint, pressedAt: Coordinate) => void) | null;
	/**
	 * A draggable marker taken in hand by a pointer, once it starts to move:
	 * once a drag, before `onMarkerMove` says where it was let go.
	 */
	readonly onMarkerTake: ((markerId: string) => void) | null;
	/** A draggable marker let go somewhere new, or moved by an arrow key. Never a press too. */
	readonly onMarkerMove: ((markerId: string, to: Coordinate) => void) | null;
	/** An arrow key on a draggable handle: a step along its line, and a long one with Shift. */
	readonly onMarkerStep: ((markerId: string, by: MarkerStep, isLong: boolean) => void) | null;
}

// Keep one extra sample to report an overflow instead of truncating the line.
export const MAX_DRAW_POINTS = 4098;

export const NO_INTERACTION: MapInteraction = {
	onMapPress: null,
	onLinePress: null,
	onMarkerTake: null,
	onMarkerMove: null,
	onMarkerStep: null
};

/** The edges of the map that something else covers, in pixels. */
export interface Insets {
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
	readonly left: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** The scale at the uncovered middle, and where a location lands on the map. */
export interface MapCamera {
	readonly metersPerPixel: number;
	project(at: Coordinate): { x: number; y: number };
}

/** The uncovered rectangle, with longitudes continuous across the date line. */
export interface MapArea {
	/** 512-pixel Mercator zoom, when reported by a map. */
	readonly zoom?: number;
	readonly center: Coordinate;
	readonly bounds: Bounds;
}

/** Past the archives' zoom 15 the map enlarges what it has; deeper than this shows nothing new. */
export const MAXIMUM_ZOOM = 18;
export const MAP_FOCUS_ID = 'map-keyboard';

export interface MapPosition {
	readonly center: Coordinate;
	readonly zoom: number;
}

export type RoutePress = (routes: MarkedRoute[], at: Coordinate) => void;
export interface RouteLayer {
	readonly enabled: boolean;
	listen(listener: RoutePress): void;
	setEnabled(enabled: boolean): void;
}

export interface MapSurface {
	setLanguage?(locale: string, text: Catalog): void;
	/** Only maps with basemap point labels need this. */
	setElevationFeet?(feet: boolean): void;
	readonly routes?: RouteLayer;
	/** Repaint the base map in place. A sketch has no tiles to change. */
	setStyle?(style: MapStyle, raised: boolean): void;
	/** Report the uncovered map now and when settled, and undefined as movement begins. */
	observeArea(report: (area: MapArea | undefined) => void): () => void;
	/** Zoom about the middle of the visible map. */
	zoomBy(step: 1 | -1): void;
	/** Return to this view after the reader closes a preview. */
	saveView(): () => void;
	/** Center the exposed map on the place in an address. */
	moveTo(position: MapPosition): void;
	/** Report the camera now and on every change until the caller stops listening. */
	observeCamera(report: (camera: MapCamera) => void): () => void;
	/**
	 * Replaces every line. Later lines are drawn over earlier ones: a way a
	 * route could take instead under every route, and on the OpenHikes map a
	 * dashed route over every solid one, whose pattern is a layer's own.
	 */
	setLines(lines: readonly MapLine[]): void;
	/**
	 * Replaces every marker: one with an id shown already is moved and
	 * relabeled where it stands, never drawn again, and one being dragged is
	 * left under the pointer until it is let go, and then put where its
	 * marker is.
	 */
	setMarkers(markers: readonly MapMarker[], dragOrigin?: object): void;
	/** Moves the highlight dot, or takes it away. */
	setHighlight(coordinate: Coordinate | null): void;
	/**
	 * Says which edges are covered, so the map keeps its subject clear of
	 * them: a map still showing its last frame takes it again inside them.
	 */
	setInsets(insets: Insets): void;
	/** Moves the camera to show all of `bounds`. */
	frame(bounds: Bounds): void;
	/** What the map reports from now on, and to whom, in place of what it reported. */
	setInteraction(interaction: MapInteraction): void;
	/** Takes the map out of the page. The surface is not used again. */
	destroy(): void;
}

/**
 * Starts a map inside `container`. Resolves once the map can be drawn on, and
 * rejects when it cannot start.
 */
export type MapSurfaceFactory = (container: HTMLElement, style: MapStyle) => Promise<MapSurface>;
