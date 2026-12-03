//
// Where Edit Route's chart draws the line and its two handles, as the iOS
// app's trimmer lays them out (RouteTrimChart.swift): the line from start to
// finish across the chart, between a handle's width either side, and each
// handle beside its cut, outside what it keeps. Kept out of the component so
// the arithmetic is tested without a browser.
//
// The silhouette is the line's heights read at even steps, two pixels apart
// as the hike's own chart reads them, never from every point, so a recording
// of 150,000 points costs no more to draw than a short walk. Its lowest
// point stands a quarter of the way up, so the shape has a body there, and a
// line with no heights is a level band.
//

import { sampleAt, type RouteProfile } from '#lib/hikes/route-profile.ts';

/** A handle's width, which the line is inset by either side (RouteTrimChart.swift:117). */
export const HANDLE_WIDTH = 18;
/** How much of the height the lowest point still stands (RouteTrimChart.swift:61). */
const FLOOR_SHARE = 0.25;
/** How far apart the silhouette is read, in pixels. */
const COLUMN_SPACING = 2;
/** How far one press of an arrow key moves a cut, as a share of the line (RouteTrimChart.swift:127). */
const KEY_STEP = 0.02;
/** How far Page Up and Page Down move it: five presses. */
const PAGE_STEP = 0.1;

/** How wide the line is drawn: the chart less a handle either side. */
function plotWidth(width: number): number {
	return Math.max(width - 2 * HANDLE_WIDTH, 1);
}

/** Where on the chart a cut `meters` along a line of `totalMeters` stands: the handles' inner edge. */
export function cutX(meters: number, totalMeters: number, width: number): number {
	const share = totalMeters > 0 ? Math.min(Math.max(meters / totalMeters, 0), 1) : 0;
	return HANDLE_WIDTH + plotWidth(width) * share;
}

/**
 * Where a cut taken hold of at `origin` meters goes when the pointer has
 * moved `dx` pixels: as far along the line as the pointer travelled across
 * the chart, so a handle never jumps to the pointer (RouteTrimChart.swift:200-207).
 */
export function draggedMeters(
	origin: number,
	dx: number,
	totalMeters: number,
	width: number
): number {
	return origin + (dx * totalMeters) / plotWidth(width);
}

/**
 * Where a key moves the cut at `meters` on a line of `totalMeters`, or `null`
 * for a key a slider does not answer: an arrow two hundredths of the line,
 * a page a tenth, and Home and End to the line's ends. Up is further along,
 * as right is.
 */
export function keyedMeters(key: string, meters: number, totalMeters: number): number | null {
	const step = totalMeters * KEY_STEP;
	const page = totalMeters * PAGE_STEP;
	const destinations = new Map([
		['ArrowRight', meters + step],
		['ArrowUp', meters + step],
		['ArrowLeft', meters - step],
		['ArrowDown', meters - step],
		['PageUp', meters + page],
		['PageDown', meters - page],
		['Home', 0],
		['End', totalMeters]
	]);
	return destinations.get(key) ?? null;
}

/**
 * SVG path data for the line's silhouette in a chart `width` by `height`:
 * its heights from `profile`, laid along a line of `totalMeters`, or a level
 * band where there are none to draw.
 */
export function silhouette(
	profile: RouteProfile | null,
	totalMeters: number,
	width: number,
	height: number
): string {
	const [left, right] = [HANDLE_WIDTH, HANDLE_WIDTH + plotWidth(width)];
	const span = profile === null ? 0 : profile.maximumMeters - profile.minimumMeters;
	if (profile === null || !(totalMeters > 0) || !(span > 0)) {
		const [top, bottom] = [height * FLOOR_SHARE, height * (1 - FLOOR_SHARE)];
		return `M${rounded(left)},${rounded(top)} H${rounded(right)} V${rounded(bottom)} H${rounded(left)} Z`;
	}
	const columns = Math.max(2, Math.round((right - left) / COLUMN_SPACING));
	const outline = Array.from({ length: columns }, (_, column) => {
		const share = column / (columns - 1);
		const { elevationMeters } = sampleAt(profile, totalMeters * share);
		const up = FLOOR_SHARE + ((1 - FLOOR_SHARE) * (elevationMeters - profile.minimumMeters)) / span;
		return `L${rounded(left + (right - left) * share)},${rounded(height * (1 - up))}`;
	});
	return `M${rounded(left)},${rounded(height)} ${outline.join(' ')} L${rounded(right)},${rounded(height)} Z`;
}

/** A tenth of a pixel is finer than a screen draws, and keeps the path short. */
function rounded(value: number): string {
	return String(Math.round(value * 10) / 10);
}
