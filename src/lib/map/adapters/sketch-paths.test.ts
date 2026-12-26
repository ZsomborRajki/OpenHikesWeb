// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { MapLine } from '../map-surface.ts';
import { routePaths } from './sketch-paths.ts';

const center = { latitude: 0, longitude: 0 };
const viewport = {
	center,
	origin: { x: 10, y: 15 },
	longitudeScale: 1,
	degreesOfLatitudePerPixel: 0.1
};
const coordinates = [center, { latitude: 1, longitude: 1 }];
const route: MapLine = {
	id: 'a',
	pieces: [coordinates],
	color: null,
	role: 'route',
	pattern: 'solid',
	stretches: [],
	pressable: true
};

describe('sketch route paths', () => {
	it('keeps the outline, line and shade on the same pieces, in order', () => {
		const [outline, stroke, shade] = routePaths(
			{ ...route, pattern: 'longDashes', stretches: [{ shade: 'easy', coordinates }] },
			viewport
		);
		expect(outline?.classList.contains('sketch-casing-shaded')).toBe(true);
		expect(stroke?.classList.contains('sketch-line-long-dashes')).toBe(true);
		expect(shade?.classList.contains('sketch-shade-easy')).toBe(true);
		expect(stroke?.getAttribute('d')).toBe(outline?.getAttribute('d'));
		expect(shade?.getAttribute('d')).toBe(stroke?.getAttribute('d'));
	});
	it('emphasizes an active library route without changing the saved color', () => {
		const colored = { ...route, color: '#314159' };
		const [plain, stroke] = routePaths(colored, viewport);
		expect(plain?.classList.contains('sketch-casing-shaded')).toBe(false);
		expect(stroke?.style.stroke).toBe('rgb(49, 65, 89)');
		const [, active] = routePaths({ ...colored, emphasized: true }, viewport);
		expect(active?.style.stroke).toBe('var(--map-emphasis)');
		expect(colored.color).toBe('#314159');
	});
});
