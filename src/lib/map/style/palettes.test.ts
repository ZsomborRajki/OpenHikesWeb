import { describe, expect, it } from 'vitest';
import { GROUND, LANDCOVER, LANDUSE } from './carto-palette.ts';
import { colorFor } from './palettes.ts';
import { darkened } from './darkening.ts';

// VectorTileDarkPaletteTests.swift measures the letters without their halo.
function luminance(hex: string): number {
	const channel = (index: number) => {
		const c = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}
function contrast(lighter: string, darker: string): number {
	return (luminance(lighter) + 0.05) / (luminance(darker) + 0.05);
}
describe('the map palettes', () => {
	it('keeps names readable over all the dark ground fills', () => {
		const place = colorFor('dark', '#222222', 'text');
		const road = colorFor('dark', '#000000', 'text');
		const fills = [
			...Object.values(LANDCOVER),
			...LANDUSE.map(([, hex]) => hex),
			GROUND.land,
			GROUND.water,
			GROUND.building
		];
		for (const hex of fills) {
			const ground = colorFor('dark', hex, 'fill');
			expect(contrast(place, ground), hex).toBeGreaterThanOrEqual(7);
			expect(contrast(road, ground), hex).toBeGreaterThanOrEqual(4.5);
		}
	});
	it('picks out a stream across woods and open ground, and streets in a town', () => {
		const fill = (hex: string) => colorFor('dark', hex, 'fill');
		const water = fill(GROUND.water);
		expect(contrast(water, fill(GROUND.land))).toBeGreaterThanOrEqual(1.6);
		expect(contrast(water, fill('#ADD19E'))).toBeGreaterThanOrEqual(1.3);
		expect(
			contrast(colorFor('dark', '#FFFFFF', 'surface'), fill('#E0DFDF'))
		).toBeGreaterThanOrEqual(1.8);
	});
	it('keeps an unlisted color in gamut and reverses the order of grays', () => {
		expect(darkened('#0000FF', false)).toBe('#719EFF');
		expect(darkened('#FFFF00', true)).toBe('#202000');
		const grays = ['#000000', '#444444', '#808080', '#BBBBBB', '#FFFFFF'];
		const levels = grays.map((hex) => luminance(darkened(hex, false)));
		expect(levels).toEqual([...levels].sort((a, b) => b - a));
		expect(colorFor('dark', '#123456', 'fill')).toBe('#506883');
		expect(colorFor('dark', '#123456', 'text')).toBe('#99BBE0');
		expect(colorFor('carto', '#123456', 'text')).toBe('#123456');
	});
});
