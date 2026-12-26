//
// The MapLibre style, as plain JSON types. The style is built here, in the
// map's domain, where no vendor library may be imported, and only the
// adapter hands it to MapLibre; `openhikes-style.test.ts` checks it against
// MapLibre's own style specification, so these types can stay loose.
//

/** A MapLibre expression: `["get", "kind"]`, `["interpolate", …]`. */
export type Expression = readonly unknown[];

/** What a layout or paint property is given: a constant or an expression. */
export type StyleValue = Expression | string | number | boolean;

export interface StyleLayer {
	readonly id: string;
	readonly type: 'background' | 'fill' | 'line' | 'symbol' | 'circle' | 'raster';
	readonly source?: 'basemap' | 'extras' | 'carto' | 'relief';
	readonly 'source-layer'?: string;
	readonly minzoom?: number;
	readonly maxzoom?: number;
	readonly filter?: Expression;
	readonly layout?: Readonly<Record<string, StyleValue>>;
	readonly paint?: Readonly<Record<string, StyleValue>>;
}
