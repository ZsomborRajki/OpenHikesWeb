//
// The lines on the OpenHikes map: GeoJSON over the roads and under the
// names, as the iOS app draws a route, in the design tokens the sketch map
// draws with. MapLibre paints, so it is handed the tokens' values rather than
// their names, read off the map's container where the page's tokens apply.
//
// In order, from the bottom: the ways a route could take instead, wide and
// gray; every route's casing; each route in its pattern, solid or in the
// app's long or short dashes, a layer each, because a pattern is the layer's
// and not a feature's; and over them the stretches a route is shaded in, in
// pieces of one color each (`shade-blends.ts`).
//

import type {
	ExpressionSpecification,
	GeoJSONSource,
	LineLayerSpecification,
	Map as MapLibreMap
} from 'maplibre-gl';
import type { Coordinate } from '#lib/general/geodesy.ts';
import type { MapLine } from '../map-surface.ts';
import { shadePieces, type ShadePalette } from '../shade-blends.ts';

const LINE_SOURCE = 'hike';
const STRETCH_SOURCE = 'hike-stretches';

/** Reads a design token's value. */
export type TokenReader = (name: string) => string;

/** Reads a design token's value off the map's container, where the page's tokens apply. */
export function tokenReader(map: MapLibreMap): TokenReader {
	const tokens = getComputedStyle(map.getContainer());
	return (name) => tokens.getPropertyValue(name).trim();
}

/** Adds the sources and layers every line is drawn into, under the first name of the style. */
export function addRouteLayers(map: MapLibreMap, token: TokenReader): void {
	for (const source of [LINE_SOURCE, STRETCH_SOURCE]) {
		map.addSource(source, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
	}
	const firstNames = map.getStyle().layers.find((layer) => layer.type === 'symbol')?.id;
	const width = pixels(token('--route-width'));
	for (const layer of routeLayers(token, width)) map.addLayer(layer, firstNames);
}

const LAYOUT = { 'line-cap': 'round', 'line-join': 'round' } as const;
// Square ends on a dash, or a short one would be a dot.
const DASHED_LAYOUT = { 'line-cap': 'butt', 'line-join': 'round' } as const;

function isRole(role: MapLine['role']): ExpressionSpecification {
	return ['==', ['get', 'role'], role];
}

function routeLayers(token: TokenReader, width: number): LineLayerSpecification[] {
	const line = (id: string, pattern: MapLine['pattern']): LineLayerSpecification => ({
		type: 'line',
		source: LINE_SOURCE,
		id,
		filter: ['all', isRole('route'), ['==', ['get', 'pattern'], pattern]],
		layout: pattern === 'solid' ? LAYOUT : DASHED_LAYOUT,
		paint: {
			'line-color': ['get', 'color'],
			'line-width': width,
			...(pattern === 'solid'
				? {}
				: { 'line-dasharray': dashes(token(DASH_TOKENS[pattern]), width) })
		}
	});
	return [
		...alternativeLayers(token),
		{
			type: 'line',
			source: LINE_SOURCE,
			id: 'hike-casing',
			filter: isRole('route'),
			layout: LAYOUT,
			paint: {
				'line-color': [
					'case',
					['get', 'shaded'],
					token('--route-shaded-casing-color'),
					token('--map-route-casing-color')
				],
				'line-width': pixels(token('--route-casing-width'))
			}
		},
		line('hike-line', 'solid'),
		line('hike-line-long-dashes', 'longDashes'),
		line('hike-line-short-dashes', 'shortDashes'),
		{
			type: 'line',
			source: STRETCH_SOURCE,
			id: 'hike-stretches',
			// A later piece over an earlier one, so a trail that doubles back draws its way back on top.
			layout: { ...LAYOUT, 'line-sort-key': ['get', 'order'] },
			paint: { 'line-color': ['get', 'color'], 'line-width': width }
		}
	];
}

/** The ways a route could take instead, under every route: a white casing, and gray over it. */
function alternativeLayers(token: TokenReader): LineLayerSpecification[] {
	return [
		{
			type: 'line',
			source: LINE_SOURCE,
			id: 'hike-alternative-casing',
			filter: isRole('alternative'),
			layout: LAYOUT,
			paint: {
				'line-color': token('--map-route-casing-color'),
				'line-width': pixels(token('--route-alternative-casing-width'))
			}
		},
		{
			type: 'line',
			source: LINE_SOURCE,
			id: 'hike-alternative',
			filter: isRole('alternative'),
			layout: LAYOUT,
			paint: {
				'line-color': ['get', 'color'],
				'line-width': pixels(token('--route-alternative-width'))
			}
		}
	];
}

const DASH_TOKENS = {
	longDashes: '--route-long-dashes',
	shortDashes: '--route-short-dashes'
} as const;

/**
 * Hands every line to the map, each in its own color or its role's, and the
 * stretches it is shaded in, which need the scale's token colors to fade.
 */
export function drawRouteLines(
	map: MapLibreMap,
	lines: readonly MapLine[],
	palette: ShadePalette | null,
	token: TokenReader
): void {
	const roleColors = {
		route: token('--route-color'),
		alternative: token('--route-alternative-color')
	};
	// Each settles once the worker has the line; nothing waits for that.
	void map.getSource<GeoJSONSource>(LINE_SOURCE)?.setData({
		type: 'FeatureCollection',
		features: lines.map((line) => ({
			type: 'Feature',
			properties: {
				color: line.color ?? roleColors[line.role],
				shaded: palette !== null && line.stretches.length > 0,
				role: line.role,
				pattern: line.pattern
			},
			geometry: {
				type: 'MultiLineString',
				coordinates: line.pieces.map((piece) => piece.map(lngLat))
			}
		}))
	});
	const pieces =
		palette === null ? [] : lines.flatMap((line) => shadePieces(line.stretches, palette));
	void map.getSource<GeoJSONSource>(STRETCH_SOURCE)?.setData({
		type: 'FeatureCollection',
		features: pieces.map((piece, order) => ({
			type: 'Feature',
			properties: { color: piece.color, order },
			geometry: { type: 'LineString', coordinates: piece.coordinates.map(lngLat) }
		}))
	});
}

/** A token's length, "5px", as a number of pixels. */
function pixels(value: string): number {
	return Number.parseFloat(value);
}

/**
 * A token's dashes, "10px 6px", in the line's widths, which is what MapLibre
 * measures a dash in.
 */
function dashes(value: string, width: number): number[] {
	return value
		.split(/\s+/)
		.map(pixels)
		.filter(Number.isFinite)
		.map((length) => length / width);
}

export function lngLat({ latitude, longitude }: Coordinate): [number, number] {
	return [longitude, latitude];
}
