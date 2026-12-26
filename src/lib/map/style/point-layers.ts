//
// The points a hiker looks for, as Carto draws them: peaks with their
// heights, huts and shelters, springs, viewpoints, stations. Read out of the
// iOS app's point table by `scripts/carto-points.ts` into `carto-points.json`,
// so the rules are data and never written by hand, as in the app.
//
// Each local icon is named `<asset>--<RRGGBB>`. The map adapter uses
// the same artwork for both tints.
//

import { METERS_PER_FOOT } from '#lib/general/units.ts';
import { colorFor } from './palettes.ts';
import { HALO } from './carto-palette.ts';
import cartoPoints from './carto-points.json' with { type: 'json' };
import { nameIn } from './label-layers.ts';
import type { Expression, StyleLayer, StyleValue } from './style-types.ts';
import { mapZoom } from './zoom-curves.ts';

interface PointBand {
	readonly from: number;
	readonly to: number;
	readonly icon: { readonly id: string; readonly size: number } | null;
	readonly text: { readonly size: number; readonly fill: string } | null;
}

interface PointRule {
	readonly kind: string;
	readonly elevation: boolean;
	readonly bands: readonly PointBand[];
}

const POINTS: readonly PointRule[] = cartoPoints.points;
const FIRST_ZOOM = 10;
const LAST_ZOOM = 19;
const KIND: Expression = ['get', 'kind'];

function pointLabel(language: string, locale: string): Expression {
	const elevation: Expression = [
		'case',
		['has', 'elevation'],
		[
			'concat',
			'\n',
			[
				'case',
				['==', ['global-state', 'elevationFeet'], true],
				[
					'number-format',
					['round', ['/', ['get', 'elevation'], METERS_PER_FOOT]],
					{ locale, unit: 'foot' }
				],
				['number-format', ['round', ['get', 'elevation']], { locale, unit: 'meter' }]
			]
		],
		''
	];
	const withHeights = POINTS.filter((point) => point.elevation).map((point) => point.kind);
	return [
		'concat',
		['coalesce', nameIn(language), ''],
		['match', KIND, withHeights, elevation, '']
	];
}

/** The points of one source. The extras' come first, so where both have a point Carto's reading wins. */
export function pointLayer(
	source: 'basemap' | 'extras',
	language: string,
	locale: string,
	dark: boolean
): StyleLayer {
	const label = pointLabel(language, locale);
	const firstZooms = POINTS.flatMap((point) => [
		point.kind,
		Math.min(...point.bands.map((band) => band.from))
	]);
	return {
		id: `points-${source}`,
		type: 'symbol',
		source,
		'source-layer': 'pois',
		minzoom: mapZoom(11),
		filter: [
			'all',
			['match', KIND, POINTS.map((point) => point.kind), true, false],
			['>=', ['+', ['zoom'], 1], ['match', KIND, ...firstZooms, 99]]
		],
		layout: {
			'icon-image': byZoom((band) => (band.icon ? iconName(band.icon.id, dark) : undefined), ''),
			'icon-size': byZoom((band) => band.icon?.size, 1),
			'text-field': byZoom((band) => (band.text === null ? undefined : label), ''),
			'text-font': ['literal', ['system-ui', 'sans-serif']],
			'text-size': byZoom((band) => band.text?.size, 10),
			'text-offset': ['literal', [0, 0.9]],
			'text-anchor': 'top',
			'text-max-width': 8,
			'text-optional': true,
			// Carto places the higher summit first. VectorTilePoints.swift:56-60
			'symbol-sort-key': ['-', 10000, ['coalesce', ['get', 'elevation'], 0]]
		},
		paint: { 'text-color': byZoom((band) => band.text?.fill, '#222222'), ...HALO }
	};
}

/** What each kind's band at each Carto zoom gives, as a step over the zoom of matches on the kind. */
function byZoom(
	pick: (band: PointBand) => StyleValue | undefined,
	fallback: StyleValue
): Expression {
	const steps: unknown[] = ['step', ['zoom']];
	for (let zoom = FIRST_ZOOM; zoom <= LAST_ZOOM; zoom++) {
		const cases = POINTS.flatMap((point) => {
			const band = point.bands.find(({ from, to }) => from <= zoom && zoom <= to);
			const value = band === undefined ? undefined : pick(band);
			return value === undefined ? [] : [point.kind, value];
		});
		// A match with no case is no expression.
		const value = cases.length > 0 ? ['match', KIND, ...cases, fallback] : fallback;
		steps.push(...(zoom === FIRST_ZOOM ? [value] : [mapZoom(zoom), value]));
	}
	return steps;
}

/** The suffix identifies the tint, so a change of map cannot reuse a stale icon. */
export function iconName(id: string, dark: boolean): string {
	if (!dark) return id;
	const base = id.slice(0, -6);
	const color = colorFor('dark', '#' + id.slice(-6), 'icon');
	return base + color.slice(1);
}

/** The one local file for each icon, also the template for its dark version. */
export function pointIconIds(): string[] {
	return [
		...new Set(
			POINTS.flatMap((point) =>
				point.bands.flatMap((band) => (band.icon === null ? [] : [band.icon.id]))
			)
		)
	];
}
