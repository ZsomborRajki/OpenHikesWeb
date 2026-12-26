import type { Insets } from './map-surface.ts';
import type { Bounds } from '#lib/general/geodesy.ts';

/** What the map shows when it has no hike to show: the Alps. */
export const OPENING_BOUNDS: Bounds = { south: 45.5, west: 6.5, north: 48.5, east: 14.5 };

/** Room around a framed subject, as a share of its size, on every side. */
const BREATHING_ROOM = 0.15;
/**
 * The least a frame spans, in degrees: about a kilometer of latitude. A
 * line that goes nowhere has no size at all, and a camera asked to show
 * nothing zooms until the map has no detail left.
 */
const MINIMUM_SPAN_DEGREES = 0.01;

/**
 * `bounds` with room around it, which is what a camera is asked to show.
 * Every map adapter frames through here, so a hike sits the same in each.
 */
export function withBreathingRoom(bounds: Bounds): Bounds {
	const latitudeRoom = roomFor(bounds.north - bounds.south);
	const longitudeRoom = roomFor(bounds.east - bounds.west);
	return {
		south: Math.max(bounds.south - latitudeRoom, -90),
		west: bounds.west - longitudeRoom,
		north: Math.min(bounds.north + latitudeRoom, 90),
		east: bounds.east + longitudeRoom
	};
}

/** How far to move each of two opposite edges apart. */
function roomFor(span: number): number {
	const padded = span * (1 + 2 * BREATHING_ROOM);
	return (Math.max(padded, MINIMUM_SPAN_DEGREES) - span) / 2;
}

/** Room between a framed hike and whatever covers the map, in pixels. */
const FRAME_MARGIN = 16;

/** Keep the entire panel clear even on a narrow map. MapLibre requires positive space inside the padding. */
export function framePadding(insets: Insets, width: number, height: number): Insets {
	const [top, bottom] = shrunk(insets.top, insets.bottom, height);
	const [left, right] = shrunk(insets.left, insets.right, width);
	return { top, bottom, left, right };
}

function shrunk(start: number, end: number, size: number): [number, number] {
	const [first, second] = [start + FRAME_MARGIN, end + FRAME_MARGIN];
	const scale = Math.min(1, Math.max(0, size - 1) / (first + second));
	return [first * scale, second * scale];
}
