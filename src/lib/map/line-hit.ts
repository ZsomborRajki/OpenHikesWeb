//
// Which line a press was on, worked out on the screen, as the iOS app works
// out a tap on a drawn route (MapCoordinator+RouteTap.swift,
// MapTrailDraftRouteChoices.swift:189-206): the pressable line nearest the
// press within a few pixels, and the point on it nearest the press.
//
// On the screen rather than on the ground, so a line is as easy to hit at
// every zoom; within a few pixels, because a line is drawn five wide and a
// press lands beside it as often as on it. Of two lines one press is as near,
// the one drawn over the other wins: a route over a way it could take
// instead, then the later of two. A route and a way beside it share their
// ends, and a press there means the route.
//
// Both maps ask this with their own projection, so a line is hit the same
// on the OpenHikes map and on the sketch.
//

import { boundsOf, longitudeNear, interpolate, type Coordinate } from '#lib/general/geodesy.ts';
import type { LinePoint, MapLine } from './map-surface.ts';

/** A point on the screen, in pixels from the map's top left corner. */
export interface ScreenPoint {
	readonly x: number;
	readonly y: number;
}

/** How far from a line a press still meets it, in pixels. */
const PRESS_REACH_PIXELS = 10;
/** Two distances closer than this are one, and the line drawn over wins. */
const SAME_DISTANCE_PIXELS = 0.5;

interface Hit {
	readonly point: LinePoint;
	readonly distance: number;
	/** Which line is drawn over which: a route over an alternative, then the later. */
	readonly rank: number;
}

/**
 * The point of the pressable line nearest `press`, within 10 pixels of it,
 * or `null` where none is. `project` puts a coordinate on the screen.
 */
export function linePointAt(
	lines: readonly MapLine[],
	press: ScreenPoint,
	project: (coordinate: Coordinate) => ScreenPoint
): LinePoint | null {
	let best: Hit | null = null;
	for (const [order, line] of lines.entries()) {
		if (!line.pressable) continue;
		const rank = (line.role === 'route' ? lines.length : 0) + order;
		for (const [pieceIndex, piece] of line.pieces.entries()) {
			const hit = nearestOnPiece(piece, press, project);
			if (hit === null || hit.distance > PRESS_REACH_PIXELS) continue;
			const candidate = {
				point: { lineId: line.id, pieceIndex, ...hit.point },
				distance: hit.distance,
				rank
			};
			if (best === null || isBetter(candidate, best)) best = candidate;
		}
	}
	return best?.point ?? null;
}

function isBetter(candidate: Hit, best: Hit): boolean {
	if (Math.abs(candidate.distance - best.distance) <= SAME_DISTANCE_PIXELS) {
		return candidate.rank > best.rank;
	}
	return candidate.distance < best.distance;
}

/** The point of `piece` nearest `press`, on the screen: the segment it is on, and how far it is. */
function nearestOnPiece(
	piece: readonly Coordinate[],
	press: ScreenPoint,
	project: (coordinate: Coordinate) => ScreenPoint
): {
	readonly point: { readonly coordinate: Coordinate; readonly segmentIndex: number };
	readonly distance: number;
} | null {
	const points = piece.map(project);
	const [first] = piece;
	const [firstPoint] = points;
	if (first === undefined || firstPoint === undefined) return null;
	let best = {
		point: { coordinate: first, segmentIndex: 0 },
		distance: Math.hypot(firstPoint.x - press.x, firstPoint.y - press.y)
	};
	for (let index = 0; index < piece.length - 1; index++) {
		const [from, to] = [piece[index], piece[index + 1]];
		const [start, end] = [points[index], points[index + 1]];
		if (from === undefined || to === undefined || start === undefined || end === undefined) break;
		const fraction = fractionAlong(start, end, press);
		const x = start.x + (end.x - start.x) * fraction;
		const y = start.y + (end.y - start.y) * fraction;
		const distance = Math.hypot(x - press.x, y - press.y);
		if (distance < best.distance) {
			best = {
				point: { coordinate: interpolate(from, to, fraction), segmentIndex: index },
				distance
			};
		}
	}
	return best;
}

/** How far along the segment from `start` to `end` the point nearest `press` is, from 0 to 1. */
function fractionAlong(start: ScreenPoint, end: ScreenPoint, press: ScreenPoint): number {
	const [dx, dy] = [end.x - start.x, end.y - start.y];
	const lengthSquared = dx * dx + dy * dy;
	if (lengthSquared === 0) return 0;
	const along = ((press.x - start.x) * dx + (press.y - start.y) * dy) / lengthSquared;
	return Math.min(Math.max(along, 0), 1);
}

type SegmentTest = (from: Coordinate, to: Coordinate) => boolean;

// Many walks can share the same valley and bounds. Check segment boxes
// without asking the map to project every vertex on each pointer move.
function touches(
	piece: readonly Coordinate[],
	nw: Coordinate,
	se: Coordinate,
	offset: number,
	hit?: SegmentTest
) {
	let from = piece[0];
	if (!from) return false;
	const west = nw.longitude - offset;
	const east = se.longitude - offset;
	for (const to of piece) {
		if (
			Math.max(from.latitude, to.latitude) >= se.latitude &&
			Math.min(from.latitude, to.latitude) <= nw.latitude &&
			Math.max(from.longitude, to.longitude) >= west &&
			Math.min(from.longitude, to.longitude) <= east &&
			(!hit || hit(from, to))
		)
			return true;
		from = to;
	}
	return false;
}

// On a north-up unpitched map a line cannot hit outside the rectangle of
// its vertices. Keep the original order and run the exact screen test on
// candidates. A rectangle split by the current world seam cannot safely
// exclude a hit from a segment whose ends were wrapped independently.
export function candidateLines(lines: readonly MapLine[]) {
	if (lines.length < 32) return () => lines;
	const boxes = lines
		.filter((line) => line.pressable)
		.map((line) => ({ line, box: boundsOf(line.pieces.flat()) }));
	return (
		press: ScreenPoint,
		center: number,
		unproject: (x: number, y: number) => Coordinate,
		forCursor?: (p: Coordinate) => ScreenPoint
	) => {
		const hit = forCursor
			? (from: Coordinate, to: Coordinate) =>
					(nearestOnPiece([from, to], press, forCursor)?.distance ?? Infinity) <= PRESS_REACH_PIXELS
			: undefined;
		const radius = PRESS_REACH_PIXELS + 1;
		const nw = unproject(press.x - radius, press.y - radius);
		const se = unproject(press.x + radius, press.y + radius);
		const nearby: MapLine[] = [];
		for (const { line, box } of boxes) {
			if (!box || box.south > nw.latitude || box.north < se.latitude) continue;
			const west = longitudeNear(box.west, center);
			const east = west + (box.east - box.west);
			if (east >= center + 180 || nw.longitude > se.longitude) {
				nearby.push(line);
				continue;
			}
			if (west > se.longitude || east < nw.longitude) continue;
			if (!line.pieces.some((piece) => touches(piece, nw, se, west - box.west, hit))) continue;
			// A cursor needs only the first real hit. A press ranks all candidates.
			if (hit) return [line];
			nearby.push(line);
		}
		return nearby;
	};
}
