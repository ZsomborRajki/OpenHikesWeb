// Waymarked Trails (https://hiking.waymarkedtrails.org/), wmt_db/data/map-styles.
// HikingRoutesStyle.swift. The masks below are the shared light palette
// in Android's HikingRoutesOverLightMap fixture. Low to high bits stand
// for local (including unclassified), regional, national and international.
import { FONTS } from './carto-palette.ts';
import { mapZoom } from './zoom-curves.ts';

type Stroke = [masks: number[], color: string, width: number, dash?: number[]];
const international = [8, 9, 10, 11, 12, 13, 14, 15];
const national = [4, 5, 6, 7, 12, 13, 14, 15];
const local = [1, 3, 5, 7, 9, 11, 13, 15];
const mixed = [10, 11, 12, 13, 14, 15];
const dots = [6, 7, 14, 15];
const country: Stroke[] = [
	[national, '#152EEC', 4],
	[[2, 3, 10, 11], '#FFA304', 3],
	[dots, '#FFA304', 3, [1, 7]]
];
const full: Stroke[] = [
	[mixed, '#B20303', 9],
	[[8, 9], '#AE2929', 9],
	[national, '#2B43F8', 6],
	[[2, 3], 'rgba(167,111,15,0.5)', 6],
	[[3, 11], '#FFCC00', 6],
	[[2, 10], '#FDB23A', 5],
	[dots, '#FDB23A', 5, [2, 10]],
	[[1], '#006666', 2.5],
	[[3, 5, 7, 9, 11, 13, 15], '#37B6B0', 2]
];
const bands: [number, number, Stroke[]][] = [
	[
		7,
		9,
		[
			[national, '#152EEC', 1.3],
			[international, '#B20303', 2]
		]
	],
	[
		9,
		10,
		[
			[[12, 13, 14, 15], '#B20303', 5.5],
			[[8, 9, 10, 11], '#B20303', 4],
			[national, '#152EEC', 3]
		]
	],
	[10, 12, [[mixed, '#B20303', 8], [[8, 9], '#B20303', 5], ...country]],
	[
		12,
		13,
		[
			[local, '#8DB9B6', 4],
			[local, '#006666', 1.5],
			[[10, 11, 14, 15], '#B20303', 6],
			[[8, 9], '#B20303', 5],
			[[12, 13, 14, 15], '#E10404', 7],
			...country
		]
	],
	[13, 14, full],
	[14, 25, [[local, 'rgba(86,82,86,0.5)', 4], ...full]]
];

export const ROUTES = 'hiking-routes';
export const routeLayers = bands.flatMap(([from, to, strokes]) =>
	strokes.map(([masks, color, width, dash], i) => ({
		id: ROUTES + '-' + String(from) + '-' + String(i),
		source: ROUTES,
		'source-layer': 'routes',
		type: 'line',
		minzoom: mapZoom(from),
		maxzoom: mapZoom(to),
		filter: ['in', ['get', 'mask'], ['literal', masks]],
		layout: { 'line-cap': dash ? 'butt' : 'round', 'line-join': 'round' },
		paint: {
			'line-color': color,
			'line-width': width,
			...(dash ? { 'line-dasharray': dash.map((length) => length / width) } : {})
		}
	}))
);

export const signLayer = {
	id: 'hiking-signs',
	type: 'symbol',
	source: ROUTES,
	'source-layer': 'signs',
	minzoom: mapZoom(7),
	layout: {
		'symbol-sort-key': ['-', ['get', 'rank']],
		'icon-image': ['get', 'icon'],
		'icon-text-fit': 'width',
		'icon-text-fit-padding': [0, 5, 0, 5],
		'text-field': ['get', 'text'],
		'text-font': FONTS.bold,
		'text-size': 8,
		'text-max-width': 0,
		'icon-padding': 5
	},
	paint: { 'text-color': ['get', 'ink'] }
};
