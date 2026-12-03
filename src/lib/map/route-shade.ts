//
// The one scale a hike's line is colored on, whatever it is colored by: a
// port of the iOS app's `RouteShade` (OpenHikes/Map/RouteShade.swift). Six
// steps from green to black, so a black stretch means "the hardest this line
// gets" in any mode, and the key under the control does not change when the
// mode does.
//
// A step is a name here, never a color. Its color is a design token,
// `--route-shade-<step>` in `design/tokens.css`, which both maps and the
// panel's key read, so the line and its key are drawn in one palette.
//

/** Every step of the scale, easiest first: the app's `RouteShade.scale`. */
export const ROUTE_SHADES = ['easiest', 'easy', 'moderate', 'hard', 'harder', 'hardest'] as const;

export type RouteShade = (typeof ROUTE_SHADES)[number];
