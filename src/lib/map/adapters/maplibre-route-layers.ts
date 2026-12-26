//
// The lines on the OpenHikes map: GeoJSON over the roads and under the
// names, as the iOS app draws a route, in the design tokens the sketch map
// draws with, the map's own where the scheme would change them: the map is
// light in either. MapLibre paints, so it is handed the tokens' values rather
// than their names, read off the map's container where the page's tokens
// apply.
//
// In order, from the bottom: the ways a route could take instead, wide and
// faint; what an edit cut off, gray; every route's casing; the solid routes,
// each followed by the stretches it is shaded in, in pieces of one color each
// (`shade-blends.ts`), in the order they were handed over, so a later route
// is drawn over the whole of an earlier one; the dashed routes, in the app's
// long or short dashes, a layer each, because a pattern is the layer's and
// not a feature's; and on top the stretch an edit works on, in orange dashes.
//
// One source, drawn unsimplified: at MapLibre's default tolerance a piece of
// a fade shorter than half a pixel is dropped from the tile, and the line's
// own color shows through where it was.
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

/** Reads a design token's value. */
export type TokenReader = (name: string) => string;

/** Reads a design token's value off the map's container, where the page's tokens apply. */
export function tokenReader(map: MapLibreMap): TokenReader {
	const tokens = getComputedStyle(map.getContainer());
	return (name) => tokens.getPropertyValue(name).trim();
}

/** Adds the sources and layers every line is drawn into, under the first name of the style. */
export function addRouteLayers(map: MapLibreMap, token: TokenReader): void {
	map.addSource(LINE_SOURCE, {
		type: 'geojson',
		tolerance: 0,
		data: { type: 'FeatureCollection', features: [] }
	});
	const firstNames = map.getStyle().layers.find((layer) => layer.type === 'symbol')?.id;
	const width = pixels(token('--route-width'));
	for (const layer of routeLayers(token, width)) map.addLayer(layer, firstNames);
	// A recording can have just one fix between two pauses.
	map.addLayer(
		{
			type: 'circle',
			id: 'hike-fixes',
			source: LINE_SOURCE,
			filter: isRole('fix'),
			paint: {
				'circle-color': ['get', 'color'],
				'circle-radius': width / 2,
				'circle-stroke-width': (pixels(token('--route-casing-width')) - width) / 2,
				'circle-stroke-color': token('--map-route-casing-color')
			}
		},
		firstNames
	);
}

const LAYOUT = { 'line-cap': 'round', 'line-join': 'round' } as const;
// Square ends on a dash, or a short one would be a dot.
const DASHED_LAYOUT = { 'line-cap': 'butt', 'line-join': 'round' } as const;

/** What a stroke of the source is: a line, by its role, or a piece of the stretches a route is shaded in. */
type StrokeRole = MapLine['role'] | 'shade' | 'fix';

function isRole(role: StrokeRole): ExpressionSpecification {
	return ['==', ['get', 'role'], role];
}

function routeLayers(token: TokenReader, width: number): LineLayerSpecification[] {
	const line = (id: string, pattern: MapLine['pattern']): LineLayerSpecification => ({
		type: 'line',
		source: LINE_SOURCE,
		id,
		filter: [
			'all',
			// A shade is drawn with the solid route it lies on.
			pattern === 'solid' ? ['any', isRole('route'), isRole('shade')] : isRole('route'),
			['==', ['get', 'pattern'], pattern]
		],
		// In the order handed over: a later piece over an earlier one, so a trail that doubles back draws its way back on top.
		layout: {
			...(pattern === 'solid' ? LAYOUT : DASHED_LAYOUT),
			'line-sort-key': ['get', 'order']
		},
		paint: {
			'line-color': ['get', 'color'],
			'line-width': width,
			...(pattern === 'solid'
				? {}
				: { 'line-dasharray': dashes(token(DASH_TOKENS[pattern]), width) })
		}
	});
	return [
		plainLayer('hike-alternative', 'alternative', pixels(token('--route-alternative-width'))),
		plainLayer('hike-removed', 'removed', width),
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
					token('--map-route-shaded-casing-color'),
					token('--map-route-casing-color')
				],
				'line-width': pixels(token('--route-casing-width'))
			}
		},
		line('hike-line', 'solid'),
		line('hike-line-long-dashes', 'longDashes'),
		line('hike-line-short-dashes', 'shortDashes'),
		pickedLayer(token)
	];
}

/**
 * A line with no casing and no pattern, in its role's color: a way a route
 * could take instead, faint, as the app draws one, or what an edit cut off.
 */
function plainLayer(
	id: string,
	role: 'alternative' | 'removed',
	width: number
): LineLayerSpecification {
	return {
		type: 'line',
		source: LINE_SOURCE,
		id,
		filter: isRole(role),
		layout: LAYOUT,
		paint: { 'line-color': ['get', 'color'], 'line-width': width }
	};
}

/** The stretch an edit works on, over everything, in the app's orange dashes. */
function pickedLayer(token: TokenReader): LineLayerSpecification {
	const width = pixels(token('--route-picked-width'));
	return {
		type: 'line',
		source: LINE_SOURCE,
		id: 'hike-picked',
		filter: isRole('picked'),
		layout: DASHED_LAYOUT,
		paint: {
			'line-color': ['get', 'color'],
			'line-width': width,
			'line-dasharray': dashes(token('--route-picked-dashes'), width)
		}
	};
}

const DASH_TOKENS = {
	longDashes: '--route-long-dashes',
	shortDashes: '--route-short-dashes'
} as const;

/** What a stroke of the source is drawn with. */
interface StrokeProperties {
	readonly role: StrokeRole;
	readonly pattern: MapLine['pattern'];
	readonly color: string;
	/** Whether a route is shaded, which darkens its casing. */
	readonly shaded: boolean;
}

interface StrokeFeature {
	readonly type: 'Feature';
	/** `order`: where it is drawn among the strokes of its layer, bottom first. */
	readonly properties: StrokeProperties & { readonly order: number };
	readonly geometry:
		| {
				readonly type: 'MultiLineString';
				readonly coordinates: [number, number][][];
		  }
		| { readonly type: 'MultiPoint'; readonly coordinates: [number, number][] };
}

/**
 * Hands every line to the map, each in its own color or its role's, and
 * after each the stretches it is shaded in, which need the scale's token
 * colors to fade.
 */
export function drawRouteLines(
	map: MapLibreMap,
	lines: readonly MapLine[],
	palette: ShadePalette | null,
	token: TokenReader
): void {
	const roleColors: Readonly<Record<MapLine['role'], string>> = {
		route: token('--map-route-color'),
		alternative: token('--map-route-alternative-color'),
		removed: token('--route-removed-color'),
		picked: token('--route-picked-color')
	};
	const features: StrokeFeature[] = [];
	const stroke = (pieces: MapLine['pieces'], properties: StrokeProperties) => {
		const lines: [number, number][][] = [];
		const fixes: [number, number][] = [];
		for (const piece of pieces) {
			if (piece.length > 1) lines.push(piece.map(lngLat));
			else if (piece[0]) fixes.push(lngLat(piece[0]));
		}
		if (lines.length)
			features.push({
				type: 'Feature',
				properties: { ...properties, order: features.length },
				geometry: { type: 'MultiLineString', coordinates: lines }
			});
		if (fixes.length)
			features.push({
				type: 'Feature',
				properties: { ...properties, role: 'fix', order: features.length },
				geometry: { type: 'MultiPoint', coordinates: fixes }
			});
	};
	for (const line of lines) {
		const shades = palette === null ? [] : shadePieces(line.stretches, palette);
		const { role, pattern } = line;
		const color = line.emphasized ? token('--map-emphasis') : (line.color ?? roleColors[role]);
		stroke(line.pieces, { role, pattern, color, shaded: shades.length > 0 });
		for (const shade of shades) {
			stroke([shade.coordinates], {
				role: 'shade',
				pattern: 'solid',
				color: shade.color,
				shaded: false
			});
		}
	}
	// It settles once the worker has the lines; nothing waits for that.
	void map.getSource<GeoJSONSource>(LINE_SOURCE)?.setData({ type: 'FeatureCollection', features });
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
