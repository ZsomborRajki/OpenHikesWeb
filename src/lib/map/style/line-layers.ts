//
// What is drawn over the roads: railways and lifts, ferries, borders, power
// lines, the edges of protected areas, and trees. VectorTileRoadStyle.swift:
// 386-492 and VectorTileStyle.swift:349-547.
//

import type { Expression, StyleLayer } from './style-types.ts';
import { mapZoom, matchOf, rounded, stopsOf, widthCurve, widthsBy } from './zoom-curves.ts';

const KIND: Expression = ['get', 'kind'];
const DETAIL: Expression = ['get', 'kind_detail'];
const NOT_SIDING: Expression = [
	'!',
	['match', ['get', 'service'], ['spur', 'siding', 'yard'], true, false]
];
const MAIN_RAIL: Expression = [
	'all',
	['==', KIND, 'rail'],
	['match', DETAIL, ['rail', 'preserved'], true, false],
	NOT_SIDING
];
const OTHER_RAIL: Readonly<Record<string, readonly [string, string]>> = {
	light_rail: ['#666666', '10 .75 12 1 13 2'],
	narrow_gauge: ['#666666', '10 .75 12 1 13 2'],
	funicular: ['#666666', '10 .75 12 1 13 2'],
	monorail: ['#666666', '10 .75 12 1 13 2'],
	tram: ['#6E6E6E', '12 .75 14 1 17 2'],
	subway: ['#999999', '12 .5 16 1'],
	miniature: ['#999999', '15 1 17 2']
};
const ROADS = { type: 'line', source: 'basemap', 'source-layer': 'roads' } as const;

export function lineLayers(): StyleLayer[] {
	return [
		...railLayers(),
		...otherTransportLayers(),
		...liftLayers(),
		...borderLayers(),
		...powerAndProtectedLayers(),
		...treeLayers()
	];
}

function railLayers(): StyleLayer[] {
	return [
		{
			...ROADS,
			id: 'aeroways',
			minzoom: mapZoom(11),
			filter: ['==', KIND, 'aeroway'],
			paint: {
				'line-color': '#BBBBCC',
				'line-width': widthsBy(DETAIL, {
					runway: stopsOf('11 2 12 4 13 6 14 12 15 18 16 24'),
					taxiway: stopsOf('11 1 12 1 13 2 14 4 15 6 16 8')
				})
			}
		},
		{
			...ROADS,
			id: 'rail',
			minzoom: mapZoom(10),
			filter: MAIN_RAIL,
			paint: {
				'line-color': '#707070',
				'line-width': widthCurve(stopsOf('10 .5 11 1 12 2 13 3 17 3 18 4'))
			}
		},
		{
			...ROADS,
			id: 'rail-dashes',
			minzoom: mapZoom(12),
			filter: MAIN_RAIL,
			paint: {
				'line-color': '#FFFFFF',
				'line-width': widthCurve(stopsOf('12 .75 13 1 17 1 18 2')),
				'line-dasharray': ['literal', [8, 8]]
			}
		}
	];
}

function otherTransportLayers(): StyleLayer[] {
	const rails = Object.entries(OTHER_RAIL);
	return [
		{
			...ROADS,
			id: 'rail-other',
			minzoom: mapZoom(10),
			filter: [
				'all',
				['==', KIND, 'rail'],
				['match', DETAIL, Object.keys(OTHER_RAIL), true, false],
				NOT_SIDING
			],
			paint: {
				'line-color': matchOf(
					DETAIL,
					Object.fromEntries(rails.map(([kind, [color]]) => [kind, color])),
					'#666666'
				),
				'line-width': widthsBy(
					DETAIL,
					Object.fromEntries(rails.map(([kind, [, widths]]) => [kind, stopsOf(widths)]))
				),
				'line-opacity': ['match', DETAIL, 'subway', 0.5, 1]
			}
		},
		{
			...ROADS,
			id: 'ferries',
			minzoom: mapZoom(8),
			filter: ['==', KIND, 'ferry'],
			paint: {
				'line-color': '#6666FF',
				'line-width': widthCurve(stopsOf('8 .5 12 1 16 2')),
				'line-dasharray': ['literal', [6, 4]]
			}
		}
	];
}

/** Lifts, from both sources, with Carto's marks for cabins and chairs. VectorTileRoadStyle.swift:457-492 */
function liftLayers(): StyleLayer[] {
	const cabins = ['cable_car', 'gondola', 'mixed_lift'];
	return (['basemap', 'extras'] as const).flatMap((source): StyleLayer[] => {
		const lift = {
			type: 'line',
			source,
			'source-layer': 'roads',
			minzoom: mapZoom(12),
			filter: ['==', KIND, 'aerialway']
		} as const;
		return [
			{ ...lift, id: `lifts-${source}`, paint: { 'line-color': '#808080', 'line-width': 1 } },
			{
				...lift,
				id: `lifts-${source}-marks`,
				layout: { 'line-cap': ['match', DETAIL, cabins, 'round', 'butt'] },
				paint: {
					'line-color': ['match', DETAIL, 'goods', '#707070', '#000000'],
					'line-width': ['match', DETAIL, cabins, 3, 'goods', 3.5, 4],
					'line-dasharray': [
						'match',
						DETAIL,
						cabins,
						['literal', [rounded(0.4 / 3), rounded(13 / 3)]],
						'goods',
						['literal', [rounded(6 / 3.5), rounded(25 / 3.5)]],
						['literal', [0.25, 7.5]]
					]
				}
			}
		];
	});
}

/** A border: which ones, from which Carto zoom, how wide, and its dashes if any. */
interface BorderLook {
	readonly id: string;
	readonly kinds: readonly string[];
	readonly from: number;
	readonly color: string;
	readonly opacity: number;
	readonly widths: string;
	readonly dashes?: Expression;
}

const PURPLE = '#8D618B';
const INK = '#845283';

/** VectorTileStyle.swift:485-523 */
const BORDERS: readonly BorderLook[] = [
	{
		id: 'border-local',
		kinds: ['county', 'locality'],
		from: 10,
		color: PURPLE,
		opacity: 0.25,
		widths: '10 .5 14 .75',
		dashes: ['literal', [2, 2]]
	},
	{
		id: 'border-region',
		kinds: ['region'],
		from: 4,
		color: PURPLE,
		opacity: 0.5,
		widths: '4 .4 8 1 10 2 14 4'
	},
	{
		id: 'border-region-ink',
		kinds: ['region'],
		from: 10,
		color: INK,
		opacity: 0.5,
		widths: '10 .6 12 1 14 1.4',
		dashes: ['literal', [12, 3, 2, 3, 2, 3]]
	},
	{
		id: 'border-country',
		kinds: ['country'],
		from: 2,
		color: PURPLE,
		opacity: 0.5,
		widths: '2 .5 4 1.2 8 3 14 8',
		dashes: ['case', ['==', ['get', 'disputed'], true], ['literal', [2, 2]], ['literal', [1, 0]]]
	},
	{
		id: 'border-country-ink',
		kinds: ['country'],
		from: 8,
		color: INK,
		opacity: 0.5,
		widths: '8 .6 10 1 14 1.8',
		dashes: ['literal', [16, 1, 4, 1]]
	}
];

function borderLayers(): StyleLayer[] {
	return BORDERS.map((border) => ({
		id: border.id,
		type: 'line',
		source: 'basemap',
		'source-layer': 'boundaries',
		minzoom: mapZoom(border.from),
		filter: ['match', KIND, border.kinds, true, false],
		paint: {
			'line-color': border.color,
			'line-opacity': border.opacity,
			'line-width': widthCurve(stopsOf(border.widths)),
			...(border.dashes === undefined ? {} : { 'line-dasharray': border.dashes })
		}
	}));
}

function extrasLine(sourceLayer: string, cartoZoom: number) {
	return {
		type: 'line',
		source: 'extras',
		'source-layer': sourceLayer,
		minzoom: mapZoom(cartoZoom)
	} as const;
}

/**
 * Power lines, and the edge of a protected area: a line along it and a band
 * inside it (VectorTileRasterizer.swift:262-278). A vector tile winds an
 * outer ring with the area on the right, so a positive offset is inside.
 */
function powerAndProtectedLayers(): StyleLayer[] {
	const color: Expression = ['match', KIND, 'aboriginal_lands', '#82643A', '#008000'];
	const opacity: Expression = ['step', ['zoom'], 0.25, mapZoom(10), 0.15];
	return [
		{
			...extrasLine('power', 14),
			id: 'power',
			paint: {
				'line-color': '#888888',
				'line-width': widthsBy(KIND, {
					line: stopsOf('14 .5 15 .6 16 .7 17 .7 18 1 19 1.2'),
					minor_line: stopsOf('16 .3 17 .4 18 .5')
				})
			}
		},
		{
			...extrasLine('protected_areas', 10),
			id: 'protected-band',
			paint: {
				'line-color': color,
				'line-opacity': opacity,
				'line-width': widthCurve(stopsOf('10 3.6 11 3.6 12 4 13 4 14 6')),
				'line-offset': widthCurve(stopsOf('10 1.8 11 1.8 12 2 13 2 14 3'))
			}
		},
		{
			...extrasLine('protected_areas', 8),
			id: 'protected-line',
			paint: {
				'line-color': color,
				'line-opacity': opacity,
				'line-width': widthCurve(stopsOf('8 1.2 9 1.5 10 1.8 11 1.8 12 2'))
			}
		}
	];
}

/** Rows of trees and single trees, from Carto zoom 16. VectorTileStyle.swift:439-447 */
function treeLayers(): StyleLayer[] {
	return [
		{
			...extrasLine('trees', 16),
			id: 'tree-rows',
			filter: ['==', ['geometry-type'], 'LineString'],
			paint: {
				'line-color': '#90C17B',
				'line-opacity': 0.6,
				'line-width': widthCurve(stopsOf('16 2.5 17 5 18 10 19 15 20 30'))
			}
		},
		{
			id: 'trees',
			type: 'circle',
			source: 'extras',
			'source-layer': 'trees',
			minzoom: mapZoom(16),
			filter: ['==', ['geometry-type'], 'Point'],
			paint: {
				'circle-color': '#90C17B',
				'circle-opacity': 0.6,
				'circle-radius': widthCurve(stopsOf('16 1.25 17 2.5 18 5 19 7.5 20 15'))
			}
		}
	];
}
