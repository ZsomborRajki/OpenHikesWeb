// VectorTileDarkPaletteTests and VectorTileDarkReadabilityTests, measured
// against the paint expressions the browser actually receives.
import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import { describe, it, expect } from 'vitest';
import { DEFAULT_ARCHIVES, TILE_SERVER } from '#lib/tiles/tile-manifest.ts';
import { darkColor } from './dark-palette.ts';
import { darkened } from './darkening.ts';
import { openHikesStyle } from './openhikes-style.ts';
import { LANDCOVER, LANDUSE } from './carto-palette.ts';

const night = openHikesStyle({
	language: 'de',
	tileServer: TILE_SERVER,
	archives: DEFAULT_ARCHIVES,
	mode: 'dark',
	reliefProtocol: 'localrelief'
});

function color(id: string, name: string, kind = '', detail = ''): string {
	const value = night.layers.find((layer) => layer.id === id)?.paint?.[name];
	if (typeof value === 'string') return value;
	const expression = createExpression(value, name);
	if (expression.result === 'error') throw new Error('Bad expression in ' + id);
	return String(
		expression.value.evaluate({ zoom: 17 }, { type: 1, properties: { kind, kind_detail: detail } })
	);
}

function luminance(hex: string) {
	const linear = (start: number) => {
		const n = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
		return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
}

function contrast(a: string, b: string) {
	const x = luminance(a),
		y = luminance(b);
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe('the dark map', () => {
	it('keeps names above the app’s minimum contrast across every ground', () => {
		const place = color('places', 'text-color', 'locality', 'town');
		const street = color('road-names', 'text-color');
		const land = color('earth', 'fill-color');
		expect(place).toBe('#ECEEF0');
		expect(luminance(land)).toBeLessThan(0.02);
		const grounds = [
			land,
			color('water', 'fill-color'),
			color('buildings', 'fill-color'),
			...Object.keys(LANDCOVER).map((kind) => color('landcover', 'fill-color', kind)),
			...LANDUSE.map(([[kind]]) => color('landuse-basemap-wide', 'fill-color', kind))
		];
		for (const ground of grounds) {
			expect(contrast(place, ground)).toBeGreaterThanOrEqual(7);
			expect(contrast(street, ground)).toBeGreaterThanOrEqual(4.5);
		}
		const water = color('water', 'fill-color');
		expect(contrast(color('water-names', 'text-color'), water)).toBeGreaterThanOrEqual(4);
		expect(contrast(color('ferries', 'line-color'), water)).toBeGreaterThanOrEqual(3);
		expect(color('places', 'text-halo-color')).toBe('rgba(15,17,19,0.9)');
	});
	it('keeps a stream visible through forest, grass, beach and sand', () => {
		const water = color('water', 'fill-color');
		const ground = (kind: string) => color('landuse-basemap-wide', 'fill-color', kind);
		for (const [kind, ratio] of Object.entries({
			forest: 1.5,
			grass: 1.25,
			beach: 1.15,
			sand: 1.3
		})) {
			expect(luminance(water)).toBeGreaterThan(luminance(ground(kind)));
			expect(contrast(water, ground(kind))).toBeGreaterThanOrEqual(ratio);
		}
		expect(contrast(ground('forest'), ground('grass'))).toBeGreaterThanOrEqual(1.2);
		expect(contrast(ground('glacier'), water)).toBeGreaterThanOrEqual(1.2);
		expect(contrast(ground('glacier'), ground('bare_rock'))).toBeGreaterThanOrEqual(1.3);
		expect(
			contrast(ground('glacier'), color('path-ground-footway', 'line-color'))
		).toBeGreaterThanOrEqual(3);
	});
	it('distinguishes streets, railways and halos that share Carto white', () => {
		expect(color('roads-ground-surface', 'line-color', 'minor_road', 'residential')).toBe(
			'#4D5157'
		);
		expect(color('roads-ground-casing', 'line-color', 'minor_road', 'residential')).toBe('#0E0F11');
		expect(color('rail-dashes', 'line-color')).toBe('#111315');
		expect(color('path-band', 'line-color')).toBe('#0F1113');
		expect(color('water-glow', 'line-color')).toBe('#0F1113');
		expect(darkColor('#d08f55', 'icon')).toBe('#E0A46E');
		expect(darkColor('#000000', 'icon')).toBe('#E6E8EB');
	});
	it('keeps the hue of unnamed colors, reducing chroma to bring them into sRGB', () => {
		expect(darkColor('#123456', 'fill')).toBe('#506883');
		expect(darkColor('#123456', 'halo')).toBe('#506883');
		expect(darkColor('#123456', 'surface')).toBe('#506883');
		expect(darkColor('#123456', 'icon')).toBe('#99BBE0');
		expect(darkened('#FFFFFF', true)).toBe('#181818');
		expect(darkened('#000000', false)).toBe('#E8E8E8');
		expect(darkened('#0000FF', false)).toBe('#719EFF');
		expect(darkened('#FFFF00', true)).toBe('#202000');
	});
});
