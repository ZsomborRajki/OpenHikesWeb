//
// The elevation chart in the map line's colors: a port of the iOS app's
// `ElevationChartShade` (OpenHikes/Hikes/Detail/ElevationChartShade.swift).
//
// Nothing is measured here. The stretches are the map's own, each with how
// far along the route it runs, which is the chart's axis; this turns them
// into the bands the chart's gradient is built from, so the red on the chart
// is the red on the map, and a climb found on one is found on the other.
//

import type { RouteShade } from '#lib/map/route-shade.ts';
import type { ShadedRun } from './shaded-run.ts';

/** One band of the chart's width, in one color. */
export interface ChartBand {
	/** Where it starts, as a share of the width from 0 to 1. */
	readonly start: number;
	/** Where it ends, as a share of the width, never before `start`. */
	readonly end: number;
	/**
	 * The step of the scale it is drawn in, or `null` for the chart's own
	 * color: a stretch nothing was measured along, as the map leaves the line
	 * there in its own.
	 */
	readonly shade: RouteShade | null;
}

/**
 * `runs` as bands across a chart from `startMeters` to `endMeters` along the
 * route, in order and with no gap between them, or none when there is
 * nothing to color.
 *
 * Held to the chart rather than trusted to it: a run that reaches back over
 * the one before starts where that one ends, one that runs past the end of
 * the chart stops there, and one left with no width is dropped.
 */
export function chartBands(
	runs: readonly Pick<ShadedRun, 'shade' | 'startMeters' | 'endMeters'>[],
	startMeters: number,
	endMeters: number
): ChartBand[] {
	const total = endMeters - startMeters;
	if (!(total > 0)) return [];
	const bands: ChartBand[] = [];
	let reached = 0;
	for (const run of runs) {
		const start = clamped((run.startMeters - startMeters) / total, reached, 1);
		const end = clamped((run.endMeters - startMeters) / total, start, 1);
		if (end <= start) continue;
		if (start > reached) bands.push({ start: reached, end: start, shade: null });
		bands.push({ start, end, shade: run.shade });
		reached = end;
	}
	if (bands.length > 0 && reached < 1) bands.push({ start: reached, end: 1, shade: null });
	return bands;
}

function clamped(value: number, lowest: number, highest: number): number {
	return Math.min(Math.max(value, lowest), highest);
}
