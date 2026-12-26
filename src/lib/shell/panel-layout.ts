//
// The shape the app takes in a window: a sheet over the map, or a panel
// beside it. The iOS app's `SheetLayout` rule, with room for web controls.
//
// The numbers live here and nowhere else. The stylesheet reads them through
// custom properties the shell sets, so a breakpoint cannot drift from the
// rule that decides it.
//

import type { Insets } from '#lib/map/map-surface.ts';
import { detentHeight, type Detent } from './sheet-detents.ts';

type PanelLayout = 'sidePanel' | 'bottomSheet';

interface WindowSize {
	readonly width: number;
	readonly height: number;
}

export const PANEL_WIDTH = 360;
/** The gap between the panel and the window's edges. */
export const PANEL_MARGIN = 12;
/** What the panel takes from the map's leading edge. */
const PANEL_INSET = PANEL_WIDTH + 2 * PANEL_MARGIN;
/** Room for a map at least as wide as the panel beside it. */
const MINIMUM_SIDE_PANEL_WINDOW_WIDTH = 2 * PANEL_INSET;
/** Below this a phone held sideways benefits from a panel. */
const COMPACT_WINDOW_HEIGHT = 480;

/**
 * In short windows keep at least 256 pixels beside the panel, so a map,
 * its scale and its controls fit even when the window is nearly square.
 */
export function panelLayout(
	{ width, height }: WindowSize,
	preferred = PANEL_WIDTH,
	hasList = false
) {
	const side =
		width >= MINIMUM_SIDE_PANEL_WINDOW_WIDTH ||
		(height < COMPACT_WINDOW_HEIGHT && width >= PANEL_INSET + 256);
	const kind: PanelLayout = side ? 'sidePanel' : 'bottomSheet';
	const paired = hasList && width >= 4 * PANEL_INSET;
	const offset = paired ? PANEL_WIDTH + PANEL_MARGIN : 0;
	// Reserve room for the map even with the list beside the open trail.
	const maximum = Math.max(PANEL_WIDTH, Math.floor((width - offset) / 2));
	const panel = Math.max(PANEL_WIDTH, Math.min(preferred, maximum));
	const docked = width >= 1080 && height >= 640;
	return {
		kind,
		paired,
		offset,
		maximum,
		panel,
		docked,
		height,
		shortMap: (bottom: number) => height - bottom < 280
	};
}

export type Layout = ReturnType<typeof panelLayout>;

/**
 * The edges of the map the panel covers.
 *
 * A sheet pulled to full height counts as resting at its middle: the map
 * above a full sheet is a sliver, and a trail framed into it would be framed
 * for nobody.
 */
export function mapInsets(layout: Layout, detent: Detent, chartHeight = 0): Insets {
	if (layout.kind === 'sidePanel')
		return {
			top: 0,
			right: 0,
			bottom: layout.docked && chartHeight > 0 ? chartHeight + 2 * PANEL_MARGIN : 0,
			left: layout.offset + layout.panel + 2 * PANEL_MARGIN
		};
	const covering = detent === 'large' ? 'medium' : detent;
	return { top: 0, right: 0, bottom: detentHeight(covering, layout.height), left: 0 };
}
