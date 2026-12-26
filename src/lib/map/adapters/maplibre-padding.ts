import type { Insets } from '../map-surface.ts';
/** Room between a framed hike and whatever covers the map, in pixels. */
const FRAME_MARGIN = 16;

/** Keep the entire panel clear even on a narrow map. MapLibre requires positive space inside the padding. */
export function framePadding(insets: Insets, container: HTMLElement): Insets {
	const [top, bottom] = shrunk(insets.top, insets.bottom, container.clientHeight);
	const [left, right] = shrunk(insets.left, insets.right, container.clientWidth);
	return { top, bottom, left, right };
}

function shrunk(start: number, end: number, size: number): [number, number] {
	const [first, second] = [start + FRAME_MARGIN, end + FRAME_MARGIN];
	const scale = Math.min(1, Math.max(0, size - 1) / (first + second));
	return [first * scale, second * scale];
}
