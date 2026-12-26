// VectorTilePalette.swift. Translate only paint colors. In particular,
// a street, a railway dash and the glow under a path all start out white.
import { hexRgb } from '../shade-blends.ts';
import { HALO } from './carto-palette.ts';
import { colorFor, type Palette, type Role } from './palettes.ts';
import type { StyleLayer, StyleValue } from './style-types.ts';

function darkHalo(): string {
	const color = colorFor('dark', '#FFFFFF', 'halo');
	const rgb = hexRgb(color);
	return rgb ? 'rgba(' + [rgb.red, rgb.green, rgb.blue, 0.9].join(',') + ')' : color;
}

function roleOf(layer: StyleLayer, property: string): Role {
	if (property === 'text-color') return 'text';
	if (property === 'text-halo-color' || layer.id === 'water-glow' || layer.id === 'path-band')
		return 'halo';
	if (layer.type === 'fill' || layer.type === 'background') return 'fill';
	if (layer.id.endsWith('-surface')) return 'surface';
	if (layer.id.endsWith('-casing')) return 'casing';
	return 'line';
}

function translated(value: StyleValue, palette: Palette, role: Role): StyleValue {
	if (typeof value === 'string') {
		if (value === HALO['text-halo-color'] && palette === 'dark') return darkHalo();
		return value.startsWith('#') ? colorFor(palette, value, role) : value;
	}
	// The output colors in a zoom step can themselves be matches on a kind.
	if (Array.isArray(value)) return value.map((part: StyleValue) => translated(part, palette, role));
	return value;
}

export function inPalette(layer: StyleLayer, palette: Palette): StyleLayer {
	if (palette === 'carto' || !layer.paint) return layer;
	const paint = { ...layer.paint };
	for (const [property, value] of Object.entries(layer.paint)) {
		if (property.endsWith('-color'))
			paint[property] = translated(value, palette, roleOf(layer, property));
	}
	return { ...layer, paint };
}
