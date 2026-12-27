import type { Catalog } from '#lib/general/catalog.ts';
//
// The map behind Edit Route, and what a press on it does: the iOS app's trim
// overlay (MapRouteTrim.swift, +KeptLine.swift, +Stretch.swift), drawn from
// the edited line itself rather than over the hike's.
//
// - What the cuts keep, in the hike's color, which a press takes hold of
//   for a pull.
// - What they cut off, gray, under it.
// - The stretch the handles pick out, or the one a pull redraws, in the
//   app's orange dashes over it.
// - A handle on either cut, which a pointer drags to the line and the arrow
//   keys step along it, and the spot a pull goes through, which a pointer
//   drags, or the arrow keys move, somewhere else. Taking either in hand
//   gives up a way still being found. Their names say they are the map's,
//   so they are not taken for the chart's sliders.
// - A pin on each of the hike's places.
//
// Every longitude is brought within half a turn of the line's first point,
// so a hike across the antimeridian is drawn over it, the short way, with
// its handles and places on it: no hike reaches half way round the world. The frame is the caller's, taken once, so the camera does
// not chase every cut.
//

import { boundsOf, longitudeNear, type Bounds, type Coordinate } from '#lib/general/geodesy.ts';
import { routePieces } from '#lib/hikes/route.ts';
import type { GpxPlace } from '#lib/hikes/gpx/gpx-reader.ts';
import { placeKindName } from '#lib/hikes/hike-figures.ts';
import { EMPTY_MAP_CONTENT, type MapContent } from '#lib/map/map-content.ts';
import type { MapInteraction, MapLine, MapMarker, MarkerStep } from '#lib/map/map-surface.ts';
import type { EditableLine } from './editable-line.ts';
import type { EditPoint } from './edit-point.ts';
import { keptStretch, spotOf, type EditSession, type Grip } from './edit-session.ts';
import { at, trimmed, type CutHandle, type Stretch } from './route-trim.ts';

/** Everything the map shows of an edit. */
export interface EditorMapState {
	readonly session: EditSession;
	/** What the edit leaves, cut: the line kept. */
	readonly edited: readonly EditPoint[];
	/** The hike's own color, "#RRGGBB", or `null` for the design's. */
	readonly tint: string | null;
	readonly places: readonly GpxPlace[];
	/** The hold on the line for a pull, while there is one. */
	readonly grip: Grip | null;
	/** Whether a press on the kept line takes hold of it. */
	readonly canPull: boolean;
	readonly frame: Bounds | null;
}

/** What a press on the map, or a marker taken, moved or stepped, asks of the edit. */
export interface EditorMapActions {
	readonly onTake: () => void;
	readonly onMoveHandle: (handle: CutHandle, toward: Coordinate) => void;
	readonly onStepHandle: (handle: CutHandle, by: MarkerStep, isLong: boolean) => void;
	readonly onTakeHold: (at: Coordinate) => void;
	readonly onPull: (through: Coordinate) => void;
}

/**
 * What the camera takes in as `line` opens: the line and its places, as the
 * hike's own screen frames them, so going from a hike to its editor leaves
 * the map where it was.
 */
export function openingFrame(line: EditableLine | null): Bounds | null {
	return line === null ? null : boundsOf([...line.route, ...line.places]);
}

/** What the map reads of an edit, and asks of it: the route editor, as the map knows it. */
export interface EditorOnMap {
	readonly session: EditSession | null;
	readonly line: EditableLine | null;
	readonly editedRoute: readonly EditPoint[];
	readonly grip: Grip | null;
	readonly canMakeSteps: boolean;
	beginDrag(): void;
	moveCutToward(handle: CutHandle, toward: Coordinate): void;
	stepCut(handle: CutHandle, by: MarkerStep, isLong: boolean): void;
	takeHold(at: Coordinate): boolean;
	pullTo(through: Coordinate): Promise<boolean>;
}

/**
 * The map for whatever `editor` has open, framed on `frame`, with every
 * press handed to it; nothing on the map while nothing is open. A pull
 * cannot be started while a stretch is picked out or a way is being found.
 */
export function editorMap(t: Catalog, editor: EditorOnMap, frame: Bounds | null): MapContent {
	const { session, line } = editor;
	if (session === null || line === null) return EMPTY_MAP_CONTENT;
	return editorMapContent(
		t,
		{
			session,
			edited: editor.editedRoute,
			tint: line.tint,
			places: line.places,
			grip: editor.grip,
			canPull: editor.canMakeSteps && !session.isSelectingStretch,
			frame
		},
		{
			onTake: () => {
				editor.beginDrag();
			},
			onMoveHandle: (handle, toward) => {
				editor.moveCutToward(handle, toward);
			},
			onStepHandle: (handle, by, isLong) => {
				editor.stepCut(handle, by, isLong);
			},
			onTakeHold: (at) => {
				editor.takeHold(at);
			},
			onPull: (through) => void editor.pullTo(through)
		}
	);
}

const MARKER_IDS = { start: 'start-handle', end: 'end-handle', via: 'via' } as const;

/** The handle a marker is, or `null` for the spot a pull goes through, or anything else. */
function handleOf(markerId: string): CutHandle | null {
	if (markerId === MARKER_IDS.start) return 'start';
	return markerId === MARKER_IDS.end ? 'end' : null;
}

/** The map for an edit: see the file header. */
export function editorMapContent(
	t: Catalog,
	state: EditorMapState,
	actions: EditorMapActions
): MapContent {
	const { session, grip } = state;
	const reference = at(session.line.route, 0).longitude;
	const near = <Point extends Coordinate>(point: Point): Point => {
		const longitude = longitudeNear(point.longitude, reference);
		return longitude === point.longitude ? point : { ...point, longitude };
	};
	const picked = session.isSelectingStretch ? keptStretch(session) : grip?.stretch;
	const kept: MapLine = {
		...plainLine('kept', 'route', state.edited.map(near)),
		color: state.tint,
		pressable: state.canPull
	};
	const lines = [
		...removedParts(session).map((cut, index) =>
			plainLine(`removed-${String(index)}`, 'removed', cut.map(near))
		),
		kept,
		...(picked === undefined
			? []
			: [plainLine('picked', 'picked', part(session, picked).map(near))])
	];
	return {
		dragOrigin: session,
		lines: lines.filter((line) => line.pieces.length > 0),
		// The places under the handles, and the end's handle over the start's, as the app stacks them.
		markers: [
			...placeMarkers(t, state.places.map(near)),
			handleMarker(t, 'start', near(spotOf(session, 'start'))),
			handleMarker(t, 'end', near(spotOf(session, 'end'))),
			...(grip === null ? [] : [viaMarker(t, near(grip.via))])
		],
		frame: state.frame,
		interaction: interactionFor(state.canPull, actions)
	};
}

/** What the cuts take off either end of the line, while they cut. */
function removedParts(session: EditSession): EditPoint[][] {
	if (session.isSelectingStretch) return [];
	const total = session.line.totalMeters;
	return [
		part(session, { from: 0, to: session.startMeters }),
		part(session, { from: session.endMeters, to: total })
	];
}

/** The line the handles stand on, from one distance along it to another: nothing for no length. */
function part(session: EditSession, stretch: Stretch): EditPoint[] {
	return trimmed(session.line.route, session.line.distances, stretch);
}

function plainLine(id: string, role: MapLine['role'], route: readonly EditPoint[]): MapLine {
	return {
		id,
		// A piece of one point draws nothing.
		pieces: routePieces(route).filter((piece) => piece.length > 1),
		color: null,
		role,
		pattern: 'solid',
		stretches: [],
		pressable: false
	};
}

function handleMarker(t: Catalog, handle: CutHandle, coordinate: Coordinate): MapMarker {
	return {
		id: MARKER_IDS[handle],
		coordinate: { latitude: coordinate.latitude, longitude: coordinate.longitude },
		role: 'handle',
		label: handle === 'start' ? t.startHandle : t.endHandle,
		symbol: null,
		glyph: null,
		draggable: true
	};
}

function viaMarker(t: Catalog, coordinate: Coordinate): MapMarker {
	return {
		id: MARKER_IDS.via,
		coordinate: { latitude: coordinate.latitude, longitude: coordinate.longitude },
		role: 'via',
		label: t.pullSpot,
		symbol: null,
		glyph: null,
		draggable: true
	};
}

function placeMarkers(t: Catalog, places: readonly GpxPlace[]): MapMarker[] {
	return places.map((place, index) => ({
		id: `place-${String(index)}`,
		coordinate: { latitude: place.latitude, longitude: place.longitude },
		role: 'place',
		label: place.unnamed ? placeKindName(place.kind, t) : place.name,
		symbol: place.kind,
		glyph: null,
		draggable: false
	}));
}

function interactionFor(canPull: boolean, actions: EditorMapActions): MapInteraction {
	return {
		onMapPress: null,
		onLinePress: canPull
			? (point) => {
					actions.onTakeHold(point.coordinate);
				}
			: null,
		onMarkerTake: (id) => {
			if (handleOf(id) !== null || id === MARKER_IDS.via) actions.onTake();
		},
		onMarkerMove: (id, to) => {
			const handle = handleOf(id);
			if (handle !== null) actions.onMoveHandle(handle, to);
			else if (id === MARKER_IDS.via) actions.onPull(to);
		},
		onMarkerStep: (id, by, isLong) => {
			const handle = handleOf(id);
			if (handle !== null) actions.onStepHandle(handle, by, isLong);
		}
	};
}
