//
// Names: along rivers, paths, roads and ridges, on lakes, and of places.
// VectorTileLabelStyle.swift:96-208, 327-451.
//
// MapLibre places labels across tile edges, where the iOS app keeps each
// name inside its tile, so the set of names shown differs; their order of
// importance is the app's, as `symbol-sort-key`.
//

import { FONTS, HALO, WATER_NAME_COLOR } from './carto-palette.ts';
import type { Expression, StyleLayer, StyleValue } from './style-types.ts';
import { curveValue, mapZoom, rounded, stopsOf, type Stops } from './zoom-curves.ts';

/** The name in the reader's language where the map has one, and the local name where not. */
export function nameIn(language: string): Expression {
	return ['coalesce', ['get', `name:${language}`], ['get', 'name']];
}

const KIND: Expression = ['get', 'kind'];
const DETAIL: Expression = ['get', 'kind_detail'];
const LINE: Expression = ['==', ['geometry-type'], 'LineString'];
const LAST_ZOOM = 20;
/** Shown once the map is at the feature's own `min_zoom`, given at Carto's zoom. */
const AT_ITS_ZOOM: Expression = ['>=', ['+', ['zoom'], 1], ['coalesce', ['get', 'min_zoom'], 0]];
const WATERWAY_SPACING = { 'text-max-angle': 15, 'symbol-spacing': 500 };

/** A name drawn along a line. */
interface LineLabel {
	readonly id: string;
	readonly source: 'basemap' | 'extras';
	readonly sourceLayer: string;
	readonly filter: Expression;
	/** The Carto zoom it is first drawn at. */
	readonly from: number;
	readonly size: StyleValue;
	readonly color: string;
	readonly face: keyof typeof FONTS;
	readonly layout?: Readonly<Record<string, StyleValue>>;
}

const MAJOR_ROAD: Expression = ['match', KIND, ['highway', 'major_road'], true, false];

const LINE_LABELS: readonly LineLabel[] = [
	{
		id: 'water-names',
		source: 'basemap',
		sourceLayer: 'water',
		filter: ['all', LINE, ['match', KIND, ['river', 'canal'], true, false]],
		from: 13,
		size: ['step', ['zoom'], 10, mapZoom(14), 12],
		color: WATER_NAME_COLOR,
		face: 'italic',
		layout: WATERWAY_SPACING
	},
	{
		id: 'stream-names',
		source: 'basemap',
		sourceLayer: 'water',
		filter: ['all', LINE, ['match', KIND, ['stream', 'ditch', 'drain'], true, false]],
		from: 15,
		size: 10,
		color: WATER_NAME_COLOR,
		face: 'italic',
		layout: { ...WATERWAY_SPACING, 'text-offset': ['literal', [0, 0.8]] }
	},
	{
		id: 'path-names',
		source: 'extras',
		sourceLayer: 'paths',
		filter: ['has', 'name'],
		from: 15,
		size: ['step', ['zoom'], 8, mapZoom(16), 9, mapZoom(17), 11],
		color: '#222222',
		face: 'regular',
		layout: {
			'text-offset': [
				'step',
				['zoom'],
				['literal', [0, 0.6]],
				mapZoom(16),
				['literal', [0, 0.8]],
				mapZoom(17),
				['literal', [0, 0.9]]
			]
		}
	},
	{
		id: 'road-names',
		source: 'basemap',
		sourceLayer: 'roads',
		filter: [
			'any',
			['all', MAJOR_ROAD, ['>=', ['zoom'], mapZoom(14)]],
			['all', MAJOR_ROAD, ['!', ['in', 'tertiary', ['coalesce', DETAIL, '']]]],
			['all', ['==', KIND, 'minor_road'], ['>=', ['zoom'], mapZoom(15)]],
			['all', ['==', DETAIL, 'pedestrian'], ['>=', ['zoom'], mapZoom(15)]]
		],
		from: 13,
		size: [
			'interpolate',
			['linear'],
			['zoom'],
			mapZoom(13),
			8,
			mapZoom(14),
			9,
			mapZoom(15),
			10,
			mapZoom(17),
			11,
			mapZoom(19),
			12
		],
		color: '#000000',
		face: 'regular'
	},
	{
		id: 'ridge-names',
		source: 'extras',
		sourceLayer: 'ridges',
		filter: ['has', 'name'],
		from: 15,
		size: 10,
		color: '#999999',
		face: 'regular',
		layout: { 'text-offset': ['literal', [0, 0.8]] }
	}
];

export function labelLayers(language: string): StyleLayer[] {
	return LINE_LABELS.map((label) => ({
		id: label.id,
		type: 'symbol',
		source: label.source,
		'source-layer': label.sourceLayer,
		minzoom: mapZoom(label.from),
		filter: label.filter,
		layout: {
			'symbol-placement': 'line',
			'text-field': nameIn(language),
			'text-font': ['literal', FONTS[label.face]],
			'text-size': label.size,
			'text-max-angle': 22.5,
			'symbol-spacing': 300,
			...label.layout
		},
		paint: { 'text-color': label.color, ...HALO }
	}));
}

/** Lakes, bays and the like, sized by the zoom they appear at. VectorTileLabelStyle.swift:96-113, 157 */
export function waterNameLayer(language: string): StyleLayer {
	return {
		id: 'water-area-names',
		type: 'symbol',
		source: 'basemap',
		'source-layer': 'water',
		minzoom: mapZoom(8),
		filter: [
			'all',
			['==', ['geometry-type'], 'Point'],
			['match', KIND, ['bay', 'strait', 'lake', 'basin', 'dock', 'water'], true, false],
			AT_ITS_ZOOM
		],
		layout: {
			'text-field': nameIn(language),
			'text-font': ['literal', FONTS.italic],
			'text-size': ['step', ['zoom'], 10, mapZoom(12), 12],
			'text-max-width': 5
		},
		paint: { 'text-color': WATER_NAME_COLOR, ...HALO }
	};
}

interface PlaceCategory {
	readonly name: string;
	readonly filter: Expression;
	readonly sizes: Stops;
	readonly color: string;
	readonly face: keyof typeof FONTS;
}

const LOCALITY: Expression = ['==', KIND, 'locality'];

/** Most important first. VectorTileLabelStyle.swift:132-159 */
const PLACES: readonly PlaceCategory[] = [
	{
		name: 'country',
		filter: ['==', KIND, 'country'],
		sizes: stopsOf('3 8 6 10 8 12'),
		color: '#9D6C9D',
		face: 'bold'
	},
	{
		name: 'region',
		filter: ['==', KIND, 'region'],
		sizes: stopsOf('5 8 8 9'),
		color: '#9D6C9D',
		face: 'italic'
	},
	{
		name: 'city',
		filter: ['==', DETAIL, 'city'],
		sizes: stopsOf('4 8 8 10 12 13 15 16'),
		color: '#222222',
		face: 'bold'
	},
	{
		name: 'town',
		filter: ['==', DETAIL, 'town'],
		sizes: stopsOf('7 8 10 10 13 12 15 14'),
		color: '#222222',
		face: 'regular'
	},
	{
		name: 'village',
		filter: ['==', DETAIL, 'village'],
		sizes: stopsOf('10 8 12 10 13 11 14 13 15 14 16 15'),
		color: '#222222',
		face: 'regular'
	},
	{
		name: 'suburb',
		filter: ['match', DETAIL, ['suburb', 'quarter'], true, false],
		sizes: stopsOf('12 11 13 12 14 14 15 14 16 15'),
		color: '#666666',
		face: 'regular'
	},
	{
		name: 'hamlet',
		filter: ['all', LOCALITY, ['==', DETAIL, 'hamlet']],
		sizes: stopsOf('14 10 15 11 16 12'),
		color: '#222222',
		face: 'regular'
	},
	{
		name: 'neighborhood',
		filter: ['any', ['==', KIND, 'neighbourhood'], ['==', DETAIL, 'neighbourhood']],
		sizes: stopsOf('15 10 16 12'),
		color: '#666666',
		face: 'regular'
	},
	{
		name: 'dwelling',
		filter: ['all', LOCALITY, ['match', DETAIL, ['isolated_dwelling', 'farm'], true, false]],
		sizes: stopsOf('15 10 16 12'),
		color: '#222222',
		face: 'regular'
	},
	{
		name: 'locality',
		filter: ['all', LOCALITY, ['==', DETAIL, 'locality']],
		sizes: stopsOf('16 10'),
		color: '#222222',
		face: 'regular'
	}
];

const CATEGORY: Expression = [
	'case',
	...PLACES.flatMap((place) => [place.filter, place.name]),
	'none'
];

/** Places last in the list and first in placement: the lowest sort key wins. */
export function placeLayer(language: string): StyleLayer {
	return {
		id: 'places',
		type: 'symbol',
		source: 'basemap',
		'source-layer': 'places',
		filter: [
			'all',
			['has', 'name'],
			AT_ITS_ZOOM,
			[
				'any',
				...PLACES.map((place) => [
					'all',
					place.filter,
					['>=', ['+', ['zoom'], 1], firstZoom(place)]
				])
			]
		],
		layout: {
			'text-field': nameIn(language),
			'text-font': byCategory(
				(place) => ['literal', FONTS[place.face]],
				['literal', FONTS.regular]
			),
			'text-size': placeSizes(),
			// Carto's five ems. VectorTileLabelStyle.swift:177
			'text-max-width': 5,
			'symbol-sort-key': [
				'+',
				['*', 1000, byCategory((_, index) => index, PLACES.length)],
				['coalesce', ['get', 'sort_key'], 0]
			]
		},
		paint: { 'text-color': byCategory((place) => place.color, '#222222'), ...HALO }
	};
}

function placeSizes(): Expression {
	const sizes: unknown[] = ['interpolate', ['linear'], ['zoom']];
	for (let zoom = Math.min(...PLACES.map(firstZoom)); zoom <= LAST_ZOOM; zoom++) {
		sizes.push(
			mapZoom(zoom),
			byCategory((place) => rounded(curveValue(place.sizes, zoom)), 0)
		);
	}
	return sizes;
}

function byCategory(
	pick: (place: PlaceCategory, index: number) => StyleValue,
	fallback: StyleValue
): Expression {
	return [
		'match',
		CATEGORY,
		...PLACES.flatMap((place, index) => [place.name, pick(place, index)]),
		fallback
	];
}

function firstZoom(place: PlaceCategory): number {
	return Math.min(...place.sizes.map(([zoom]) => zoom));
}
