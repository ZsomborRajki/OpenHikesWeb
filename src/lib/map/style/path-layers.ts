//
// Paths, which a hiking map is for: footways, cycleways, bridleways, tracks
// and steps, from the extras, where every one of them is from the first zoom
// Carto draws it. VectorTilePathStyle.swift:153-266.
//
// Carto's dashes are in pixels and depend on the surface, and on a track's
// grade; MapLibre's are in multiples of the line's width, so each is divided
// by the width at its zoom.
//

import { INK } from './carto-palette.ts';
import type { Expression, StyleLayer } from './style-types.ts';
import { curveValue, mapZoom, rounded, stopsOf, widthCurve, type Stops } from './zoom-curves.ts';

export type Level = 'tunnel' | 'ground' | 'bridge';

interface PathLook {
	/** The Carto zoom it is first drawn at. */
	readonly first: number;
	readonly open: string;
	/** Its color where access is "no": paler, and only from Carto zoom 15. */
	readonly closed: string;
	readonly cap: 'round' | 'butt';
	readonly opacity: number;
	readonly widths: Stops;
}

const PATHS = {
	footway: {
		first: 14,
		open: INK.footway,
		closed: '#BBBBBB',
		cap: 'round',
		opacity: 1,
		widths: stopsOf('14 .7 15 1 16 1.3 18 1.3 19 1.6')
	},
	cycleway: {
		first: 13,
		open: '#0000FF',
		closed: '#9999FF',
		cap: 'round',
		opacity: 1,
		widths: stopsOf('13 .7 14 .7 15 .9 17 .9 18 1 19 1.3')
	},
	bridleway: {
		first: 13,
		open: '#008000',
		closed: '#AADDAA',
		cap: 'butt',
		opacity: 1,
		widths: stopsOf('13 .3 14 .3 15 1.2')
	},
	track: {
		first: 13,
		open: '#996600',
		closed: '#E2C5BB',
		cap: 'round',
		opacity: 0.8,
		widths: stopsOf('13 .5 14 .5 15 1.5')
	},
	steps: {
		first: 14,
		open: INK.footway,
		closed: '#BBBBBB',
		cap: 'butt',
		opacity: 1,
		widths: stopsOf('14 .7 15 3')
	}
} satisfies Readonly<Record<string, PathLook>>;

/** A track's dashes by grade, in pixels: [from Carto zoom 15, before it]. */
const GRADE_DASHES: Readonly<Record<string, readonly [readonly number[], readonly number[]]>> = {
	grade1: [[], []],
	grade2: [
		[11, 4],
		[8.8, 3.2]
	],
	grade3: [
		[7, 5],
		[5.6, 4]
	],
	grade4: [
		[4, 6],
		[3.2, 4.8]
	],
	grade5: [
		[2, 8],
		[1.6, 6.4]
	]
};

const NEAR = 15;
const LAST_DASHED_ZOOM = 19;
const KIND: Expression = ['get', 'kind'];
const CLOSED: Expression = ['==', ['get', 'access'], 'no'];

/** The paths of one level: the pale band under open ground paths, then each kind, open and closed. */
export function pathLayers(level: Level, levelFilter: Expression): StyleLayer[] {
	return [
		...(level === 'ground' ? [band(levelFilter)] : []),
		...Object.entries(PATHS).flatMap(([kind, look]) => {
			const base = {
				type: 'line',
				source: 'extras',
				'source-layer': 'paths',
				layout: { 'line-cap': look.cap, 'line-join': 'round' }
			} as const;
			const paint = {
				'line-width': widthCurve(look.widths),
				'line-dasharray': dashes(kind, look),
				'line-opacity': look.opacity
			};
			const kindFilter: Expression = ['all', levelFilter, ['==', KIND, kind]];
			return [
				{
					...base,
					id: `path-${level}-${kind}`,
					minzoom: mapZoom(look.first),
					filter: [...kindFilter, ['!', CLOSED]],
					paint: { ...paint, 'line-color': look.open }
				},
				{
					...base,
					id: `path-${level}-${kind}-closed`,
					minzoom: mapZoom(Math.max(NEAR, look.first)),
					filter: [...kindFilter, CLOSED],
					paint: { ...paint, 'line-color': look.closed }
				}
			];
		})
	];
}

/** The white band under every path from Carto zoom 15. VectorTilePathStyle.swift:75-105 */
function band(levelFilter: Expression): StyleLayer {
	const widths: unknown[] = [];
	for (let zoom = NEAR; zoom <= 20; zoom++) {
		const others = Object.entries(PATHS)
			.filter(([kind]) => kind !== 'track')
			.flatMap(([kind, look]) => [kind, rounded(curveValue(look.widths, zoom) + 2)]);
		const track = rounded(curveValue(PATHS.track.widths, zoom) + 2);
		// The firmer tracks' band is narrower. VectorTilePathStyle.swift:96-98, 184
		const trackBand = ['match', ['get', 'tracktype'], ['grade1', 'grade2'], 2.75, track];
		widths.push(mapZoom(zoom), ['match', KIND, 'track', trackBand, ...others, 3]);
	}
	return {
		id: 'path-band',
		type: 'line',
		source: 'extras',
		'source-layer': 'paths',
		minzoom: mapZoom(NEAR),
		filter: levelFilter,
		layout: { 'line-cap': 'round', 'line-join': 'round' },
		paint: {
			'line-color': '#FFFFFF',
			'line-opacity': 0.4,
			'line-width': ['interpolate', ['linear'], ['zoom'], ...widths]
		}
	};
}

/** The dashes of `kind` at every Carto zoom it is drawn at, in widths. */
function dashes(kind: string, look: PathLook): Expression {
	const steps: unknown[] = ['step', ['zoom']];
	for (let zoom = look.first; zoom <= LAST_DASHED_ZOOM; zoom++) {
		const dash = inWidths(dashesInPixels(kind, zoom), curveValue(look.widths, zoom));
		steps.push(...(zoom === look.first ? [dash] : [mapZoom(zoom), dash]));
	}
	return steps;
}

/** Carto's dashes at `zoom`, in pixels: an array, or a match on the surface or the grade. */
function dashesInPixels(kind: string, zoom: number): Expression {
	const near = zoom >= NEAR;
	if (kind === 'steps') return ['literal', [2, 1]];
	if (kind === 'bridleway') return ['literal', [4, 2]];
	if (kind === 'track') {
		const grades = Object.entries(GRADE_DASHES).flatMap(([grade, [nearDash, farDash]]) => [
			grade,
			['literal', near ? nearDash : farDash]
		]);
		return ['match', ['get', 'tracktype'], ...grades, ['literal', [5, 4, 2, 4]]];
	}
	if (!near) return ['literal', [1, 3]];
	return [
		'match',
		['get', 'surface'],
		'paved',
		['literal', zoom >= 17 ? [3, 3] : [zoom === NEAR ? 2 : 3, 3.5]],
		'unpaved',
		['literal', [1, 4]],
		['literal', zoom === NEAR ? [1, 3, 2, 4] : [1, 4, 2, 3]]
	];
}

/** Pixels as multiples of `width`. An empty dash is a solid line, which MapLibre writes [1, 0]. */
function inWidths(expression: Expression, width: number): Expression {
	if (expression[0] === 'literal') {
		const pixels = expression[1] as readonly number[];
		return [
			'literal',
			pixels.length === 0 ? [1, 0] : pixels.map((value) => rounded(value / width))
		];
	}
	return expression.map((part, index) =>
		index >= 2 && Array.isArray(part) ? inWidths(part, width) : part
	);
}
