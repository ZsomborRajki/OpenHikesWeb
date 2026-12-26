//
// OpenStreetMap Carto's colors and figures, as the iOS app's OpenHikes map
// draws them. Each table cites the Swift file it is copied from, under
// OpenHikes/Tiles/Vector/ in the app's repository; a change there is a change
// here.
//
// This folder is the one place outside `design/tokens.css` where a color is
// written: these are data copied from another renderer, not the web app's
// own design, and a token per Carto color would be a second copy of the
// table under other names.
//

import type { Stops } from './zoom-curves.ts';

/** VectorTileStyle.swift:24-31 */
export const GROUND = {
	ocean: '#AAD3DF',
	land: '#F2EFE9',
	water: '#AAD3DF',
	building: '#D9D0C9',
	buildingOutline: '#C4B6AB',
	cliff: '#999999',
	park: '#C8FACC'
} as const;

/** ESA WorldCover's classes, below Carto zoom 8. VectorTileStyle.swift:55-63 */
export const LANDCOVER = {
	forest: '#ADD19E',
	grassland: '#CDEBB0',
	farmland: '#EEF0D5',
	scrub: '#C8D7AB',
	glacier: '#DDECEC',
	barren: '#EEE5DC',
	urban_area: '#E0DFDF'
} as const;

// VectorTileRoadStyle.swift, VectorTilePathStyle.swift and VectorTilePainter+Relief.swift.
// The map samples use the same inks as their full-size counterparts.
export const INK = {
	primary: '#FCD6A4',
	primaryCasing: '#A06B00',
	street: '#FFFFFF',
	footway: '#FA8072',
	contour: '#8C6A4A',
	height: '#735237'
} as const;

/** Landuse kinds by color. VectorTileStyle.swift:72-107 */
export const LANDUSE: readonly (readonly [readonly string[], string])[] = [
	[['forest', 'wood'], '#ADD19E'],
	[['grass', 'meadow', 'grassland', 'village_green', 'garden'], '#CDEBB0'],
	[['scrub'], '#C8D7AB'],
	[['heath'], '#D6D99F'],
	[['farmland', 'greenhouse_horticulture'], '#EEF0D5'],
	[['farmyard'], '#F5DCBA'],
	[['orchard', 'vineyard', 'plant_nursery'], '#AEDFA3'],
	[['allotments'], '#C9E1BF'],
	[['residential'], '#E0DFDF'],
	[['commercial'], '#F2DAD9'],
	[['retail'], '#FFD6D1'],
	[['industrial', 'railway', 'works', 'wastewater_plant', 'water_works'], '#EBDBE8'],
	[['power'], '#E3CBDF'],
	[['cemetery', 'grave_yard'], '#AACBAF'],
	[['hospital', 'school', 'university', 'college', 'kindergarten'], '#FFFFE5'],
	[['pitch', 'track'], '#88E0BE'],
	[
		[
			'playground',
			'stadium',
			'sports_centre',
			'fitness_station',
			'fitness_centre',
			'water_park',
			'recreation_ground',
			'dog_park'
		],
		'#DFFCE2'
	],
	[['golf_course', 'miniature_golf', 'camp_site', 'caravan_site', 'picnic_site'], '#DEF6C0'],
	[['pedestrian', 'platform'], '#DDDDE8'],
	[['parking'], '#EEEEEE'],
	[['garages'], '#DFDDCE'],
	[['aerodrome'], '#E9E7E2'],
	[['apron'], '#DADAE0'],
	[['rest_area'], '#EFC8C8'],
	[['religious'], '#D0D0D0'],
	[['beach', 'shoal'], '#FFF1BA'],
	[['sand'], '#F5E9C6'],
	[['bare_rock', 'scree', 'shingle'], '#EEE5DC'],
	[['glacier', 'ice_rink'], '#DDECEC'],
	[['salt_pond'], '#AAD3DF'],
	[['quarry'], '#C5C3C3'],
	[['landfill'], '#B6B592'],
	[['construction', 'brownfield'], '#C7C7B4']
];

/**
 * The kinds that cover wide ground. The app sorts a tile's areas largest
 * first (VectorTilePainter+Ground.swift:445-456); a style cannot measure, so
 * these go under the rest.
 */
export const WIDE_LANDUSE = [
	'forest',
	'wood',
	'farmland',
	'grassland',
	'meadow',
	'heath',
	'scrub',
	'residential',
	'bare_rock',
	'scree',
	'shingle',
	'glacier',
	'industrial',
	'commercial',
	'retail',
	'aerodrome',
	'military'
];

const NARROW_WATER: Stops = [
	[12, 0.8],
	[13, 1.4],
	[14, 2],
	[15, 2.5],
	[16, 3],
	[17, 3.5],
	[18, 4]
];
const DITCH: Stops = [
	[12, 0.8],
	[13, 1.4],
	[14, 2],
	[16, 2],
	[17, 3]
];

/** Waterway widths. VectorTileStyle.swift:114-131, 200-219 */
export const WATER_LINES = {
	river: [
		[8, 0.7],
		[9, 1.2],
		[10, 1.5],
		[11, 1.5],
		[12, 2.3],
		[13, 3],
		[14, 4.5],
		[15, 6],
		[16, 8],
		[17, 10],
		[18, 12]
	],
	canal: NARROW_WATER.map(([zoom, value]) => [zoom, value * 1.4] as const),
	stream: NARROW_WATER,
	drain: DITCH,
	ditch: DITCH
} satisfies Readonly<Record<string, Stops>>;

/** Text and its halo. VectorTileLabelStyle.swift:184-185 */
export const HALO = { 'text-halo-color': 'rgba(255,255,255,0.9)', 'text-halo-width': 1.5 };

/**
 * Faces for local fonts. With no `glyphs`, MapLibre sets text in the
 * browser's own fonts, and system-ui is San Francisco on Apple devices, the
 * app's own face. MapLibre reads the weight and the style from the first
 * name alone and cannot parse "system-ui Bold", so a bold or italic face
 * leads with a name no device has.
 */
export const FONTS = {
	regular: ['system-ui', 'sans-serif'],
	bold: ['OpenHikes Bold', 'system-ui', 'sans-serif'],
	italic: ['OpenHikes Italic', 'system-ui', 'sans-serif']
} as const;

export const WATER_NAME_COLOR = '#4D80B3';
