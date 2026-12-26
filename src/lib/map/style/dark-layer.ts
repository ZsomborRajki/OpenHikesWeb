import { darkColor } from './dark-palette.ts';
import type { StyleLayer, StyleValue } from './style-types.ts';

function roleOf(id: string, property: string) {
	if (property === 'text-halo-color' || id === 'water-glow' || id === 'path-band') return 'halo';
	if (property === 'text-color') return 'text';
	if (property === 'fill-color' || property === 'background-color') return 'fill';
	if (id.endsWith('-surface')) return 'surface';
	if (id.endsWith('-casing')) return 'casing';
	return 'line';
}

// Carto paint holds a literal or nested matches and steps. Keep the zoom
// stops, class names and transparent fallbacks in those expressions intact.
function recolor(value: unknown, role: ReturnType<typeof roleOf>): unknown {
	if (Array.isArray(value)) return value.map((child: unknown) => recolor(child, role));
	if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) return value;
	return darkColor(value, role);
}

export function darkLayer(layer: StyleLayer): StyleLayer {
	const paint: Record<string, StyleValue> = { ...layer.paint };
	for (const [name, value] of Object.entries(paint)) {
		if (!name.endsWith('-color')) continue;
		const role = roleOf(layer.id, name);
		paint[name] = recolor(value, role) as StyleValue;
	}
	return { ...layer, paint };
}
