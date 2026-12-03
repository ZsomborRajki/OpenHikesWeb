//
// Whether a hike's own color can be read on the panel it is drawn in.
//
// The tint is data: the hiker picks it, and the document carries any
// "#RRGGBB". The app hands out tints that read on either scheme, but a hiker
// can choose white, or black, and the elevation profile drawn in it would be
// lost on the panel's ground. Where it would, the chart draws it over the
// faint casing a profile in the map's colors always has.
//
// "Lost" is WCAG's: short of 3:1 for the parts of a graphic it is read by.
// The panel is glass, so its ground is measured where it is plainest: near
// white in the light scheme, and in the dark one no darker than the opaque
// panel of reduced transparency, #1E1E20 under the group's white wash, which
// comes to #303032.
//

import { hexRgb, type Rgb } from '#lib/map/shade-blends.ts';

/** On which scheme's panel a tint falls short. */
export interface TintLegibility {
	readonly isFaintOnLight: boolean;
	readonly isFaintOnDark: boolean;
}

/** WCAG's least contrast for the parts of a graphic it is read by. */
const LEAST_CONTRAST = 3;
/** The relative luminance of the light panel's ground, near white. */
const LIGHT_GROUND = 1;
/** The relative luminance of the dark panel's ground at its darkest, #303032. */
const DARK_GROUND = 0.0298;

/** Where `tint`, "#RRGGBB", would be lost on the panel. A tint that is no color is lost nowhere. */
export function tintLegibility(tint: string): TintLegibility {
	const rgb = hexRgb(tint);
	if (rgb === null) return { isFaintOnLight: false, isFaintOnDark: false };
	const luminance = relativeLuminance(rgb);
	return {
		isFaintOnLight: contrast(luminance, LIGHT_GROUND) < LEAST_CONTRAST,
		isFaintOnDark: contrast(luminance, DARK_GROUND) < LEAST_CONTRAST
	};
}

/** WCAG's contrast ratio between two relative luminances: 1 for none, 21 for black on white. */
function contrast(first: number, second: number): number {
	return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** WCAG's relative luminance of an sRGB color. */
function relativeLuminance({ red, green, blue }: Rgb): number {
	const linear = (channel: number) => {
		const value = channel / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}
