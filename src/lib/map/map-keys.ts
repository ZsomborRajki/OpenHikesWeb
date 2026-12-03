//
// What the keyboard does on a map that reports presses, so that whatever a
// pointer does to it, a key can do too:
//
// - Enter or Space on the map presses the middle of what the panel leaves
//   uncovered, where the reader moved the map to with the arrow keys, as a
//   click there would: on a line within reach, or on bare map.
// - An arrow key on a focused marker that can be dragged moves it ten
//   pixels that way, or fifty with Shift: a stop moves as far on every map,
//   at every zoom, as a hand would drag it. Never past the edge of what the
//   panel leaves uncovered, where the focus on it could no longer be seen.
// - An arrow key on a handle steps it along its line instead, on with Right
//   or Up and back with Left or Down, as a slider's keys do: which way the
//   line runs on the screen is no business of the keys.
//
// Both maps ask this, each with its own projection.
//

import type { ScreenPoint } from './line-hit.ts';
import type { Insets, MarkerStep } from './map-surface.ts';

/** How far an arrow key moves a marker, in pixels, and with Shift. */
const NUDGE_PIXELS = 10;
const LARGE_NUDGE_PIXELS = 50;
/** How far inside the uncovered part a moved marker is kept: half a stop's pin, and its ring. */
const NUDGE_MARGIN_PIXELS = 16;

const DIRECTIONS: Readonly<Record<string, ScreenPoint>> = {
	ArrowUp: { x: 0, y: -1 },
	ArrowDown: { x: 0, y: 1 },
	ArrowLeft: { x: -1, y: 0 },
	ArrowRight: { x: 1, y: 0 }
};

/** How far `key` moves a focused marker, on the screen, or `null` for a key that moves none. */
export function nudgeFor(key: string, isLarge: boolean): ScreenPoint | null {
	const direction = Object.hasOwn(DIRECTIONS, key) ? DIRECTIONS[key] : undefined;
	if (direction === undefined) return null;
	const pixels = isLarge ? LARGE_NUDGE_PIXELS : NUDGE_PIXELS;
	return { x: direction.x * pixels, y: direction.y * pixels };
}

const STEPS: Readonly<Record<string, MarkerStep>> = {
	ArrowRight: 1,
	ArrowUp: 1,
	ArrowLeft: -1,
	ArrowDown: -1
};

/** Which way `key` steps a focused handle along its line, or `null` for a key that steps none. */
export function stepFor(key: string): MarkerStep | null {
	return Object.hasOwn(STEPS, key) ? (STEPS[key] ?? null) : null;
}

/** Whether `key` on the map presses it, as a click would: Enter, or Space. */
export function pressesMap(key: string): boolean {
	return key === 'Enter' || key === ' ';
}

/** The middle of the part of a map `width` by `height` that `insets` leave uncovered. */
export function uncoveredMiddle(width: number, height: number, insets: Insets): ScreenPoint {
	const clearWidth = Math.max(width - insets.left - insets.right, 0);
	const clearHeight = Math.max(height - insets.top - insets.bottom, 0);
	return { x: insets.left + clearWidth / 2, y: insets.top + clearHeight / 2 };
}

/** `point` moved by `by`. */
export function movedBy(point: ScreenPoint, by: ScreenPoint): ScreenPoint {
	return { x: point.x + by.x, y: point.y + by.y };
}

/** A map's size on the screen, in pixels. */
export interface ScreenSize {
	readonly width: number;
	readonly height: number;
}

/**
 * `point` moved by `by`, but no further out of the part of a map `size` that
 * `insets` leave uncovered than it was: a marker moved by a key stays in
 * sight, and one already out of it only ever comes back towards it.
 */
export function nudged(
	point: ScreenPoint,
	by: ScreenPoint,
	size: ScreenSize,
	insets: Insets
): ScreenPoint {
	const margin = NUDGE_MARGIN_PIXELS;
	return {
		x: within(point.x, by.x, insets.left + margin, size.width - insets.right - margin),
		y: within(point.y, by.y, insets.top + margin, size.height - insets.bottom - margin)
	};
}

/** `at` moved by `by` along one axis, held between `low` and `high` unless it was outside them already. */
function within(at: number, by: number, low: number, high: number): number {
	if (by > 0) return Math.max(at, Math.min(at + by, high));
	if (by < 0) return Math.min(at, Math.max(at + by, low));
	return at;
}
