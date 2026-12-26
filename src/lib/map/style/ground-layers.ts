//
// The ground: land and sea, what covers the land, water, buildings and
// cliffs, in the order the iOS app paints them (VectorTileRasterizer.swift:
// 182-200). Roads and paths go over all of it, in `road-layers.ts`.
//

import { GROUND, LANDCOVER, LANDUSE, WATER_LINES, WIDE_LANDUSE } from './carto-palette.ts';
import type { Expression, StyleLayer } from './style-types.ts';
import { mapZoom, matchOf, rounded, widthCurve, widthsBy } from './zoom-curves.ts';

const KIND: Expression = ['get', 'kind'];
const POLYGON: Expression = ['==', ['geometry-type'], 'Polygon'];
const LINE: Expression = ['==', ['geometry-type'], 'LineString'];
const NOTHING = 'rgba(0,0,0,0)';

export function groundLayers(relief: StyleLayer[]): StyleLayer[] {
	// VectorTilePainter+Relief.swift. Lakes cover the noise in their heights.
	return [...landLayers(), ...relief, ...waterLayers(), ...builtLayers()];
}

function landLayers(): StyleLayer[] {
	const landuseColor = ['match', KIND, ...LANDUSE.flat(), NOTHING];
	const landuseKinds = LANDUSE.flatMap(([kinds]) => kinds);
	// The wide kinds under the small ones, from both sources.
	const landuse = (['wide', 'small'] as const).flatMap((size) =>
		(['basemap', 'extras'] as const).map((source): StyleLayer => ({
			id: `landuse-${source}-${size}`,
			type: 'fill',
			source,
			'source-layer': 'landuse',
			minzoom: source === 'extras' ? mapZoom(8) : 0,
			filter: [
				'all',
				POLYGON,
				['match', KIND, landuseKinds, true, false],
				['match', KIND, WIDE_LANDUSE, size === 'wide', size !== 'wide']
			],
			paint: { 'fill-color': landuseColor }
		}))
	);
	return [
		{ id: 'background', type: 'background', paint: { 'background-color': GROUND.ocean } },
		{
			id: 'earth',
			type: 'fill',
			source: 'basemap',
			'source-layer': 'earth',
			filter: ['==', KIND, 'earth'],
			paint: { 'fill-color': GROUND.land }
		},
		{
			id: 'landcover',
			type: 'fill',
			source: 'basemap',
			'source-layer': 'landcover',
			maxzoom: mapZoom(8),
			paint: { 'fill-color': matchOf(KIND, LANDCOVER, NOTHING) }
		},
		...landuse,
		{
			id: 'parks',
			type: 'fill',
			source: 'extras',
			'source-layer': 'parks',
			minzoom: mapZoom(10),
			paint: { 'fill-color': GROUND.park }
		},
		...glacierAndMud()
	];
}

/** VectorTileStyle.swift:171-176, 242-244 */
function glacierAndMud(): StyleLayer[] {
	return [
		{
			id: 'glacier-edge',
			type: 'line',
			source: 'basemap',
			'source-layer': 'landuse',
			minzoom: mapZoom(5),
			filter: ['==', KIND, 'glacier'],
			paint: {
				'line-color': '#99CCFF',
				'line-width': ['step', ['zoom'], 1, mapZoom(10), 1.5],
				'line-dasharray': [
					'step',
					['zoom'],
					['literal', [1, 0]],
					mapZoom(10),
					['literal', [rounded(4 / 1.5), rounded(2 / 1.5)]]
				]
			}
		},
		{
			id: 'mud',
			type: 'fill',
			source: 'extras',
			'source-layer': 'landuse',
			minzoom: mapZoom(9),
			filter: ['==', KIND, 'mud'],
			paint: { 'fill-color': '#CBB19A', 'fill-opacity': 0.3 }
		}
	];
}

/** Glows, lines, then areas. VectorTilePainter+Ground.swift:89-147 */
function waterLayers(): StyleLayer[] {
	const { stream, ditch, drain, canal } = WATER_LINES;
	const narrowWidths = { stream, ditch, drain, canal };
	const narrow = Object.keys(narrowWidths);
	return [
		{
			id: 'water-glow',
			type: 'line',
			source: 'basemap',
			'source-layer': 'water',
			minzoom: mapZoom(13),
			maxzoom: mapZoom(18),
			filter: ['all', LINE, ['match', KIND, narrow, true, false]],
			layout: { 'line-cap': 'round', 'line-join': 'round' },
			paint: {
				'line-color': '#FFFFFF',
				'line-width': widthsBy(KIND, narrowWidths, 0.6),
				'line-opacity': [
					'step',
					['zoom'],
					0.7,
					mapZoom(14),
					0.85,
					mapZoom(16),
					0.75,
					mapZoom(17),
					0.6
				]
			}
		},
		{
			id: 'water-lines',
			type: 'line',
			source: 'basemap',
			'source-layer': 'water',
			minzoom: mapZoom(8),
			filter: ['all', LINE, ['match', KIND, Object.keys(WATER_LINES), true, false]],
			layout: { 'line-cap': 'round', 'line-join': 'round' },
			paint: { 'line-color': GROUND.water, 'line-width': widthsBy(KIND, WATER_LINES) }
		},
		{
			id: 'water',
			type: 'fill',
			source: 'basemap',
			'source-layer': 'water',
			filter: POLYGON,
			paint: { 'fill-color': GROUND.water }
		},
		...waterStructures()
	];
}

/** Piers and breakwaters. VectorTileStyle.swift:252-258, 399-402 */
function waterStructures(): StyleLayer[] {
	return [
		{
			id: 'pier-areas',
			type: 'fill',
			source: 'basemap',
			'source-layer': 'landuse',
			minzoom: mapZoom(12),
			filter: ['==', KIND, 'pier'],
			paint: { 'fill-color': GROUND.land }
		},
		{
			id: 'pier-lines',
			type: 'line',
			source: 'basemap',
			'source-layer': 'roads',
			minzoom: mapZoom(12),
			filter: ['all', ['==', KIND, 'path'], ['==', ['get', 'kind_detail'], 'pier']],
			layout: { 'line-cap': 'square' },
			paint: {
				'line-color': GROUND.land,
				'line-width': widthCurve([
					[12, 0.5],
					[13, 1],
					[14, 1],
					[15, 2],
					[16, 2],
					[17, 4]
				])
			}
		},
		{
			id: 'breakwaters',
			type: 'line',
			source: 'extras',
			'source-layer': 'breakwaters',
			minzoom: mapZoom(12),
			paint: {
				'line-color': '#AAAAAA',
				'line-width': widthCurve([
					[12, 1],
					[13, 2],
					[15, 2],
					[16, 4]
				])
			}
		}
	];
}

/** Buildings, military land, cliffs and ridges. VectorTileRasterizer.swift:202-216 */
function builtLayers(): StyleLayer[] {
	const building: Expression = ['all', POLYGON, ['!=', KIND, 'building_part']];
	return [
		{
			id: 'buildings',
			type: 'fill',
			source: 'basemap',
			'source-layer': 'buildings',
			minzoom: mapZoom(14),
			filter: building,
			paint: { 'fill-color': GROUND.building }
		},
		{
			id: 'building-outlines',
			type: 'line',
			source: 'basemap',
			'source-layer': 'buildings',
			minzoom: mapZoom(15),
			filter: building,
			paint: { 'line-color': GROUND.buildingOutline, 'line-width': 0.5 }
		},
		{
			// VectorTileStyle.swift:561-577; the hatch waits for the patterns.
			id: 'military-tint',
			type: 'fill',
			source: 'basemap',
			'source-layer': 'landuse',
			minzoom: mapZoom(8),
			filter: ['match', KIND, ['military', 'naval_base', 'airfield'], true, false],
			paint: { 'fill-color': '#FF5555', 'fill-opacity': 0.08 }
		},
		...cliffLayers()
	];
}

/** Plain lines, until the teeth and the dots are drawn as patterns. */
function cliffLayers(): StyleLayer[] {
	return [
		{
			id: 'cliffs',
			type: 'line',
			source: 'extras',
			'source-layer': 'cliffs',
			minzoom: mapZoom(13),
			paint: {
				'line-color': GROUND.cliff,
				'line-width': widthCurve([
					[13, 0.5],
					[16, 1],
					[20, 2]
				])
			}
		},
		{
			id: 'ridges',
			type: 'line',
			source: 'extras',
			'source-layer': 'ridges',
			minzoom: mapZoom(14),
			paint: {
				'line-color': GROUND.cliff,
				'line-width': widthCurve([
					[14, 0.75],
					[16, 1],
					[20, 2]
				]),
				'line-dasharray': ['match', KIND, 'arete', ['literal', [1, 0]], ['literal', [2, 3]]]
			}
		}
	];
}
