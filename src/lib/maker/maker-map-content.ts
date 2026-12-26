import { fill, type Catalog } from '#lib/general/catalog.ts';
//
// The map behind the trail being drawn, and what a press on it does: the
// iOS app's draft overlay (MapTrailDraftOverlay.swift,
// MapTrailDraftRouteChoices.swift).
//
// - The legs, in the design's green: solid where they follow a path or were
//   drawn straight on purpose, in long dashes where no path joins their
//   ends, and in short ones while a path is being found. A leg is a piece of
//   its line, so a press on it says which leg it was.
// - Under them, wide and gray, the other ways the router found for a leg.
// - A numbered pin on each stop, which a pointer drags and the arrow keys
//   move.
//
// A click on bare map puts a stop down where `stop-placement.ts` says; a
// click on a leg puts one into that leg, where the click was and not on the
// line, as the app drops one (MapTrailDraftSelection.swift:94-105): a stop
// stays where the hiker put it. A click on another way takes it; a stop let
// go somewhere moves there. The frame is the caller's, so the
// camera does not chase every stop put down.
//
// Drawn with continuous longitudes, as the viewer draws a hike: a trail
// across the antimeridian is framed (`draftFrame`) and drawn over it the
// short way, every line, stop and color moved by whole turns to the side of
// the world its stops are on. A press there comes back onto the globe's
// longitudes, which is where a stop is kept.
//

import {
	boundsOf,
	continuousLongitudes,
	longitudeNear,
	type Bounds,
	type Coordinate
} from '#lib/general/geodesy.ts';
import { linePointAt } from '#lib/map/line-hit.ts';
import type { MapCamera } from '#lib/map/map-surface.ts';
import type { MapContent } from '#lib/map/map-content.ts';
import type { MapInteraction, MapLine, MapMarker, ShadedStretch } from '#lib/map/map-surface.ts';
import { roleOf, roleTitle, type TrailDraft } from './trail-draft.ts';
import { isDegraded, type TrailLeg } from './trail-leg.ts';

/** What a press on the map asks of the drawing. */
export interface MakerMapActions {
	readonly dragOrigin?: object;
	readonly onDraw?: MapInteraction['onDraw'];
	/** A stop put down at `at`: into the leg at `onLeg` when the press was on one. */
	readonly onAddStop: (at: Coordinate, onLeg?: number) => void;
	readonly onMoveStop: (index: number, to: Coordinate) => void;
	readonly onChooseAlternative: (legIndex: number, alternative: number) => void;
}

type LegLine = 'route' | 'routing' | 'degraded';

const LEG_PATTERNS: Readonly<Record<LegLine, MapLine['pattern']>> = {
	route: 'solid',
	routing: 'shortDashes',
	degraded: 'longDashes'
};

/**
 * The map for `draft`: its legs, the ways a leg could take instead, its
 * stops, and `stretches` over the solid legs, framed on `frame`.
 */
export function makerMapContent(
	t: Catalog,
	draft: TrailDraft,
	stretches: readonly ShadedStretch[],
	frame: Bounds | null,
	actions: MakerMapActions
): MapContent {
	const near = besideStops(draft);
	const legsOf = legGroups(draft);
	const alternatives = alternativeLines(draft.legs, near);
	const shaded = stretches.map((stretch) => ({
		...stretch,
		coordinates: stretch.coordinates.map(near)
	}));
	const routes = (Object.keys(legsOf) as LegLine[])
		.filter((id) => legsOf[id].length > 0)
		.map((id): MapLine => ({
			id,
			pieces: legsOf[id].map((index) => (draft.legs[index]?.coordinates ?? []).map(near)),
			color: null,
			role: 'route',
			pattern: LEG_PATTERNS[id],
			stretches: id === 'route' ? shaded : [],
			pressable: true
		}));
	return {
		lines: [...alternatives.map(({ line }) => line), ...routes],
		markers: stopMarkers(t, draft, near),
		dragOrigin: actions.dragOrigin ?? draft,
		frame,
		interaction: interactionFor(draft, legsOf, alternatives, actions)
	};
}

/** What frames `draft`'s stops: with continuous longitudes, the short way across the antimeridian. */
export function draftFrame(draft: TrailDraft): Bounds | null {
	return boundsOf(
		continuousLongitudes([
			...draft.stops,
			...draft.legs.flatMap((leg) => (leg.drawing ? leg.coordinates : []))
		])
	);
}

/** Moves a coordinate by whole turns of longitude to the side of the world `draft`'s stops are on. */
function besideStops(draft: TrailDraft): (coordinate: Coordinate) => Coordinate {
	const frame = draftFrame(draft);
	const middle = frame === null ? 0 : (frame.west + frame.east) / 2;
	return (coordinate) => {
		const longitude = longitudeNear(coordinate.longitude, middle);
		return longitude === coordinate.longitude ? coordinate : { ...coordinate, longitude };
	};
}

/** A coordinate a map reported, on the globe's longitudes, from -180° to 180°. */
function onGlobe(coordinate: Coordinate): Coordinate {
	return { latitude: coordinate.latitude, longitude: longitudeNear(coordinate.longitude, 0) };
}

/** Which of the lines a leg is drawn in: dashed while it waits, or where no path was found. */
function legLine(leg: TrailLeg): LegLine {
	if (leg.snap.status === 'routing') return 'routing';
	return isDegraded(leg.snap) ? 'degraded' : 'route';
}

interface AlternativeLine {
	readonly line: MapLine;
	readonly legIndex: number;
	readonly alternative: number;
}

function alternativeLines(
	legs: readonly TrailLeg[],
	near: (coordinate: Coordinate) => Coordinate
): AlternativeLine[] {
	return legs.flatMap((leg, legIndex) =>
		leg.alternatives.map((way, alternative) => ({
			line: {
				id: `alternative-${String(legIndex)}-${String(alternative)}`,
				pieces: [way.coordinates.map(near)],
				color: null,
				role: 'alternative',
				pattern: 'solid',
				stretches: [],
				pressable: true
			},
			legIndex,
			alternative
		}))
	);
}

/**
 * A numbered pin on each stop, as every pin of the app's shows its number,
 * named by its number and by its role where that is more than the number:
 * "Stop 1, Start", "Stop 2". The number it shows is in its name, so it can
 * be asked for by what it shows.
 */
function stopMarkers(
	t: Catalog,
	draft: TrailDraft,
	near: (coordinate: Coordinate) => Coordinate
): MapMarker[] {
	return draft.stops.map((stop, index) => {
		const role = roleOf(draft, index);
		const number = fill(t.stopNumber, { number: index + 1 });
		return {
			id: stop.id,
			coordinate: near({ latitude: stop.latitude, longitude: stop.longitude }),
			role: 'stop',
			label: role.kind === 'stop' ? number : `${number}, ${roleTitle(t, role)}`,
			symbol: null,
			glyph: String(index + 1),
			draggable: true
		};
	});
}

function interactionFor(
	draft: TrailDraft,
	legsOf: Readonly<Record<LegLine, readonly number[]>>,
	alternatives: readonly AlternativeLine[],
	actions: MakerMapActions
): MapInteraction {
	return {
		...(actions.onDraw ? { onDraw: actions.onDraw } : {}),
		onMapPress: (at) => {
			actions.onAddStop(onGlobe(at));
		},
		onLinePress: ({ lineId, pieceIndex }, pressedAt) => {
			const way = alternatives.find(({ line }) => line.id === lineId);
			if (way !== undefined) {
				actions.onChooseAlternative(way.legIndex, way.alternative);
				return;
			}
			const legs = Object.hasOwn(legsOf, lineId) ? legsOf[lineId as LegLine] : [];
			actions.onAddStop(onGlobe(pressedAt), legs[pieceIndex]);
		},
		onMarkerTake: null,
		onMarkerMove: (markerId, to) => {
			const index = draft.stops.findIndex((stop) => stop.id === markerId);
			if (index >= 0) actions.onMoveStop(index, onGlobe(to));
		},
		// A stop is no handle: its keys move it across the map.
		onMarkerStep: null
	};
}

function legGroups(draft: TrailDraft) {
	const legsOf: Record<LegLine, number[]> = { route: [], routing: [], degraded: [] };
	draft.legs.forEach((leg, index) => legsOf[legLine(leg)].push(index));

	return legsOf;
}

// The place pin consumes the click. Test the ground at its center against
// the same route pieces in the same paint order as a direct map press.
export function legAtPlace(
	draft: TrailDraft,
	lines: readonly MapLine[],
	place: Coordinate,
	camera: MapCamera | undefined
) {
	if (!camera) return undefined;
	const hit = linePointAt(
		lines.filter((line) => line.role === 'route'),
		camera.project(besideStops(draft)(place)),
		(point) => camera.project(point)
	);
	if (!hit) return undefined;
	return legGroups(draft)[hit.lineId as LegLine][hit.pieceIndex];
}
