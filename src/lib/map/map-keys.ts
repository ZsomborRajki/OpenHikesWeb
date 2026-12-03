//
// What the keyboard does on a map that reports presses, so that whatever a
// pointer does to it, a key can do too:
//
// - Enter or Space on the map presses the middle of what the panel leaves
//   uncovered, where the reader moved the map to with the arrow keys.
// - An arrow key on a focused marker that can be dragged moves it ten
//   pixels that way, or fifty with Shift: a stop moves as far on every map,
//   at every zoom, as a hand would drag it.
//
// Both maps ask this, each with its own projection.
//

import type { ScreenPoint } from './line-hit.ts';
import type { Insets } from './map-surface.ts';

/** How far an arrow key moves a marker, in pixels, and with Shift. */
const NUDGE_PIXELS = 10;
const LARGE_NUDGE_PIXELS = 50;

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
