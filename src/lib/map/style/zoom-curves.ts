//
// Widths and sizes along the zoom, as the iOS app's `ZoomCurve` evaluates
// them (VectorTileStyle.swift:589-611): nothing below the first stop,
// geometric between stops, the last value past the last.
//
// The iOS figures are Carto's, at Carto's zoom for 256-pixel tiles. MapLibre
// takes only 512-pixel vector tiles, so its zoom is one less for the same
// ground scale: `mapZoom` converts every zoom. A curve becomes a MapLibre
// interpolation sampled at every whole Carto zoom, so whole zooms match the
// app exactly and MapLibre interpolates linearly in between.
//

import type { Expression, StyleValue } from './style-types.ts';

/** A zoom and the value there, at Carto's zoom. */
export type Stops = readonly (readonly [number, number])[];

/** The last Carto zoom the iOS curves are written to. */
const LAST_CARTO_ZOOM = 20;

/** MapLibre's zoom for Carto's `zoom`. */
export function mapZoom(cartoZoom: number): number {
	return cartoZoom - 1;
}

/** A value to three decimals: more is noise in a style, and bytes in the bundle. */
export function rounded(value: number): number {
	return Math.round(value * 1000) / 1000;
}

/** The curve's value at Carto zoom `zoom`. */
export function curveValue(stops: Stops, zoom: number): number {
	let before: readonly [number, number] | null = null;
	for (const stop of stops) {
		const [stopZoom, value] = stop;
		if (zoom < stopZoom) {
			if (before === null) return 0;
			const [fromZoom, fromValue] = before;
			return fromValue * (value / fromValue) ** ((zoom - fromZoom) / (stopZoom - fromZoom));
		}
		before = stop;
	}
	return before?.[1] ?? 0;
}

/** One curve as a MapLibre zoom interpolation. */
export function widthCurve(stops: Stops): Expression {
	const expression: unknown[] = ['interpolate', ['linear'], ['zoom']];
	for (let zoom = stops[0]?.[0] ?? 0; zoom <= LAST_CARTO_ZOOM; zoom++) {
		expression.push(mapZoom(zoom), rounded(curveValue(stops, zoom)));
	}
	return expression;
}

/**
 * Several curves chosen by `key`: one interpolation whose stops are `match`
 * expressions. `extra` is added to every value that is drawn at all.
 */
export function widthsBy(
	key: Expression,
	table: Readonly<Record<string, Stops>>,
	extra = 0
): Expression {
	const first = Math.min(...Object.values(table).map((stops) => stops[0]?.[0] ?? 0));
	const expression: unknown[] = ['interpolate', ['linear'], ['zoom']];
	for (let zoom = first; zoom <= LAST_CARTO_ZOOM; zoom++) {
		const values = Object.entries(table).flatMap(([name, stops]) => {
			const value = curveValue(stops, zoom);
			return [name, rounded(value > 0 ? value + extra : 0)];
		});
		expression.push(mapZoom(zoom), ['match', key, ...values, 0]);
	}
	return expression;
}

/** `["match", key, name, value, …, fallback]` from a table. */
export function matchOf(
	key: Expression,
	table: Readonly<Record<string, StyleValue>>,
	fallback: StyleValue
): Expression {
	return ['match', key, ...Object.entries(table).flat(), fallback];
}

/**
 * "5 .5 8 1" as the stops [[5, 0.5], [8, 1]]: a zoom, then its value, in
 * pairs. The tables read as the app's own do, a road to a line.
 */
export function stopsOf(text: string): Stops {
	return Array.from(
		text.matchAll(/(\S+)\s+(\S+)/g),
		([, zoom, value]) => [Number(zoom), Number(value)] as const
	);
}
