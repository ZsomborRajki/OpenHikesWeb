// TileProvider.swift. The two pairs follow the device's appearance. Carto
// is always the Standard raster map, only ever chosen explicitly.
export const MAP_STYLES = {
	openhikes: { name: 'OpenHikes', dark: false, relief: false },
	dark: { name: 'OpenHikes Dark', dark: true, relief: false },
	terrain: { name: 'OpenHikes Terrain', dark: false, relief: true },
	terrainDark: { name: 'OpenHikes Terrain Dark', dark: true, relief: true },
	carto: { name: 'OSM Carto', dark: false, relief: false }
} as const;

export type MapStyle = keyof typeof MAP_STYLES;

export function forAppearance(style: MapStyle, dark: boolean): MapStyle {
	if (style === 'carto') return style;
	if (MAP_STYLES[style].relief) return dark ? 'terrainDark' : 'terrain';
	return dark ? 'dark' : 'openhikes';
}
