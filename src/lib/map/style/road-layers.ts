//
// Roads, in three levels: tunnels, the ground, bridges. Each level draws
// every casing, then its paths, then every surface, as the iOS app does
// (VectorTilePainter+Roads.swift:51-72), so a bridge's road passes over
// the path beneath it and a crossing never shows a casing across a road.
//
// The figures are VectorTileRoadStyle.swift:129-166 (order) and 337-385
// (colors and widths).
//

import { INK } from './carto-palette.ts';
import { pathLayers, type Level } from './path-layers.ts';
import type { Expression, StyleLayer } from './style-types.ts';
import { curveValue, mapZoom, rounded, stopsOf as stops, type Stops } from './zoom-curves.ts';

interface RoadLook {
	readonly fill: string;
	readonly casing: string;
	readonly widths: Stops;
	/** How it is drawn before it has a surface, at Carto zoom 12: thin and gray. */
	readonly far?: Stops;
}

const MOTORWAY: RoadLook = {
	fill: '#E892A2',
	casing: '#DC2A67',
	widths: stops('5 .5 8 1 10 2 12 3 14 6 16 12 20 48')
};
const TRUNK: RoadLook = {
	fill: '#F9B29C',
	casing: '#C84E2F',
	widths: stops('6 .5 9 1 11 2 12 3 14 5 16 10 20 40')
};
const PRIMARY: RoadLook = {
	fill: INK.primary,
	casing: INK.primaryCasing,
	widths: stops('8 .5 10 1 12 2 14 5 16 9 20 36')
};
const SECONDARY: RoadLook = {
	fill: '#F7FABF',
	casing: '#707D05',
	widths: stops('9 .5 11 1 12 2 14 4 16 8 20 32')
};
const TERTIARY: RoadLook = {
	fill: INK.street,
	casing: '#8F8F8F',
	widths: stops('10 .5 12 1 14 4 16 7 20 25')
};
const MINOR_WIDTHS = stops('12 .5 13 1 14 2 16 6 20 24');

const ROADS = {
	motorway: MOTORWAY,
	trunk: TRUNK,
	primary: PRIMARY,
	secondary: { ...SECONDARY, far: stops('9 1 10 1.1 11 1.1') },
	tertiary: { ...TERTIARY, far: stops('10 .7 11 .7') },
	motorway_link: MOTORWAY,
	trunk_link: TRUNK,
	primary_link: PRIMARY,
	secondary_link: SECONDARY,
	tertiary_link: TERTIARY,
	service: { fill: INK.street, casing: '#BBBBBB', widths: stops('14 1 16 3 20 12') },
	minor_service: {
		fill: INK.street,
		casing: '#BBBBBB',
		widths: stops('16 2 17 3.5 18 4.75 19 5.5')
	},
	minor: { fill: INK.street, casing: '#BBBBBB', widths: MINOR_WIDTHS },
	living_street: { fill: '#EDEDED', casing: '#BBBBBB', widths: MINOR_WIDTHS },
	pedestrian: { fill: '#DDDDE8', casing: '#999999', widths: stops('13 1 14 2 16 6 20 24') }
} satisfies Readonly<Record<string, RoadLook>>;

type RoadClass = keyof typeof ROADS;

/** Carto's z-order: later classes are drawn over earlier ones. */
const Z_ORDER: readonly RoadClass[] = [
	'service',
	'minor_service',
	'tertiary_link',
	'secondary_link',
	'primary_link',
	'trunk_link',
	'motorway_link',
	'pedestrian',
	'living_street',
	'minor',
	'tertiary',
	'secondary',
	'primary',
	'trunk',
	'motorway'
];

/** The casing's edge on each side. VectorTileRoadStyle.swift:19 */
const CASING_EDGE = stops('12 .5 14 .75 16 1 20 2');
/** The Carto zoom a road gets its casing and its color. VectorTileRoadStyle.swift:37 */
const SURFACED = 12;
const LAST_ZOOM = 20;

/** A basemap road's class, from Protomaps' `kind` and `kind_detail`. */
const BASEMAP_CLASS: Expression = [
	'match',
	['get', 'kind'],
	'highway',
	['match', ['get', 'kind_detail'], 'motorway_link', 'motorway_link', 'motorway'],
	'major_road',
	[
		'match',
		['get', 'kind_detail'],
		[
			'tertiary_link',
			'secondary_link',
			'primary_link',
			'trunk_link',
			'secondary',
			'primary',
			'trunk'
		],
		['get', 'kind_detail'],
		'tertiary'
	],
	'minor_road',
	['match', ['get', 'kind_detail'], 'service', 'service', 'minor'],
	'path',
	['match', ['get', 'kind_detail'], 'pedestrian', 'pedestrian', 'none'],
	'other',
	['match', ['get', 'kind_detail'], 'living_street', 'living_street', 'none'],
	'none'
];

/** The extras' service roads stand in for the basemap's. VectorTilePainter+Roads.swift:78-94 */
const SERVICE_CLASS: Expression = [
	'match',
	['get', 'service'],
	['parking_aisle', 'driveway', 'drive-through'],
	'minor_service',
	'service'
];

const LEVELS: Readonly<Record<Level, Expression>> = {
	tunnel: ['==', ['get', 'is_tunnel'], true],
	ground: ['all', ['!=', ['get', 'is_tunnel'], true], ['!=', ['get', 'is_bridge'], true]],
	bridge: ['==', ['get', 'is_bridge'], true]
};

interface RoadSet {
	readonly id: string;
	readonly source: 'basemap' | 'extras';
	readonly sourceLayer: string;
	readonly key: Expression;
	readonly classes: readonly RoadClass[];
}

const MAIN: RoadSet = {
	id: 'roads',
	source: 'basemap',
	sourceLayer: 'roads',
	key: BASEMAP_CLASS,
	classes: (Object.keys(ROADS) as RoadClass[]).filter(
		(name) => name !== 'service' && name !== 'minor_service'
	)
};
const SERVICE: RoadSet = {
	id: 'service',
	source: 'extras',
	sourceLayer: 'service_roads',
	key: SERVICE_CLASS,
	classes: ['service', 'minor_service']
};

/** Every road and path, level by level. */
export function roadLayers(): StyleLayer[] {
	return (['tunnel', 'ground', 'bridge'] as const).flatMap((level) => [
		...(level === 'tunnel' ? [] : [casing(SERVICE, level), casing(MAIN, level)]),
		...pathLayers(level, LEVELS[level]),
		surface(SERVICE, level),
		surface(MAIN, level)
	]);
}

function casing(set: RoadSet, level: Level): StyleLayer {
	return {
		id: `${set.id}-${level}-casing`,
		type: 'line',
		source: set.source,
		'source-layer': set.sourceLayer,
		minzoom: mapZoom(SURFACED),
		filter: filterFor(set, level),
		layout: {
			'line-cap': level === 'bridge' ? 'butt' : 'round',
			'line-join': 'round',
			'line-sort-key': sortKey(set)
		},
		paint: {
			'line-color': byClass(set, (look) => look.casing, '#BBBBBB'),
			'line-width': casingWidth(set)
		}
	};
}

function surface(set: RoadSet, level: Level): StyleLayer {
	return {
		id: `${set.id}-${level}-surface`,
		type: 'line',
		source: set.source,
		'source-layer': set.sourceLayer,
		filter: filterFor(set, level),
		layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': sortKey(set) },
		paint: {
			'line-color': [
				'step',
				['zoom'],
				byClass(set, (look) => (look.far === undefined ? look.fill : '#BBBBBB'), INK.street),
				mapZoom(SURFACED),
				byClass(set, (look) => look.fill, INK.street)
			],
			'line-width': surfaceWidth(set),
			// A tunnel is drawn faint. VectorTileRasterizer.swift:33
			...(level === 'tunnel' ? { 'line-opacity': 0.45 } : {})
		}
	};
}

function filterFor(set: RoadSet, level: Level): Expression {
	return [
		'all',
		['==', ['geometry-type'], 'LineString'],
		LEVELS[level],
		['match', set.key, set.classes, true, false]
	];
}

function sortKey(set: RoadSet): Expression {
	return ['match', set.key, ...set.classes.flatMap((name) => [name, Z_ORDER.indexOf(name)]), 0];
}

function byClass(set: RoadSet, pick: (look: RoadLook) => string, fallback: string): Expression {
	return ['match', set.key, ...set.classes.flatMap((name) => [name, pick(ROADS[name])]), fallback];
}

/** The surface's width: before Carto zoom 12 the far look's, from 12 the road's own. */
function surfaceWidth(set: RoadSet): Expression {
	return widthsAcross(
		set,
		Math.min(...set.classes.map((name) => firstZoom(ROADS[name]))),
		(look, zoom) =>
			look.far !== undefined && zoom < SURFACED
				? curveValue(look.far, zoom)
				: curveValue(look.widths, zoom)
	);
}

/** The casing's width: the surface and an edge either side, where the road has a surface. */
function casingWidth(set: RoadSet): Expression {
	return widthsAcross(set, SURFACED, (look, zoom) => {
		const width = curveValue(look.widths, zoom);
		return width > 0 ? width + 2 * curveValue(CASING_EDGE, zoom) : 0;
	});
}

function widthsAcross(
	set: RoadSet,
	from: number,
	width: (look: RoadLook, zoom: number) => number
): Expression {
	const expression: unknown[] = ['interpolate', ['linear'], ['zoom']];
	for (let zoom = from; zoom <= LAST_ZOOM; zoom++) {
		const values = set.classes.flatMap((name) => [name, rounded(width(ROADS[name], zoom))]);
		expression.push(mapZoom(zoom), ['match', set.key, ...values, 0]);
	}
	return expression;
}

function firstZoom(look: RoadLook): number {
	return Math.min(...(look.far ?? look.widths).map(([zoom]) => zoom));
}
