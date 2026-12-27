// VectorTileTerrainPalette.swift. The light terrain map softens the land
// so hills show through. The night pair share the same ground colors.
import { MAP_STYLES, type MapStyle } from '../map-style.ts';
import { darkColor } from './dark-palette.ts';

type Table = Readonly<Record<string, string>>;
type Role = Parameters<typeof darkColor>[1];
const TERRAIN: Table = {
	'#F2EFE9': '#F4F3EC', // land
	'#ADD19E': '#CFE4C3', // forest, wood
	'#CDEBB0': '#E3F0D2', // grass, meadow
	'#EEF0D5': '#F1F2E2', // farmland
	'#C8D7AB': '#DCE6C8', // scrub
	'#D6D99F': '#E4E6C4', // heath
	'#EEE5DC': '#EEE9E3', // bare rock, scree
	'#DDECEC': '#E6F1F1', // a glacier
	'#C8FACC': '#DBF5DC', // a park
	'#AEDFA3': '#D2EAC8', // an orchard, a vineyard
	'#E0DFDF': '#E9E8E6' // residential, built-up land
};

export type Palette = 'carto' | 'dark' | 'terrain';

export function paletteFor(mode: MapStyle): Palette {
	const { dark, relief } = MAP_STYLES[mode];
	return dark ? 'dark' : relief ? 'terrain' : 'carto';
}

export function colorFor(palette: Palette, hex: string, role: Role): string {
	if (palette === 'terrain' && role === 'fill') return TERRAIN[hex] ?? hex;
	return palette === 'dark' ? darkColor(hex, role) : hex;
}
