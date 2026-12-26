import { describe, expect, it } from 'vitest';
import { mapInsets, panelLayout } from './panel-layout.ts';

describe('panel layout', () => {
	it.each([
		['a laptop', 1280, 800, 'sidePanel'],
		['a tablet upright', 820, 1180, 'sidePanel'],
		['the narrowest window with room for a map beside the panel', 768, 800, 'sidePanel'],
		['a window a pixel narrower than that', 767, 800, 'bottomSheet'],
		['a phone upright', 393, 852, 'bottomSheet'],
		['a narrow short window', 390, 400, 'bottomSheet'],
		['a nearly square window', 430, 410, 'bottomSheet'],
		['a narrow landscape window', 639, 375, 'bottomSheet'],
		['a landscape window with room for the controls', 640, 375, 'sidePanel'],
		['a phone on its side', 667, 375, 'sidePanel']
	])('lays out %s (%d × %d) with a %s', (_, width, height, expected) => {
		expect(panelLayout({ width, height }).kind).toBe(expected);
	});

	it('fits two columns and a chart around the exposed map, clamping the requested width', () => {
		const wide = panelLayout({ width: 1600, height: 900 }, 900, true);
		expect(wide.panel).toBe(614);
		expect(wide.shortMap(700)).toBe(true);
		expect(mapInsets(wide, 'medium', 210)).toEqual({ top: 0, right: 0, left: 1010, bottom: 234 });
		const short = panelLayout({ width: 1080, height: 460 }, 100);
		expect(mapInsets(short, 'medium', 210).bottom).toBe(0);
		expect(short.panel).toBe(360);
	});

	it('covers the leading edge of the map with a side panel', () => {
		expect(mapInsets(panelLayout({ width: 1280, height: 800 }), 'medium')).toEqual({
			top: 0,
			right: 0,
			bottom: 0,
			left: 384
		});
	});

	it('covers the bottom of the map with a sheet, as high as its detent', () => {
		expect(mapInsets(panelLayout({ width: 393, height: 852 }), 'compact').bottom).toBe(104);
		expect(mapInsets(panelLayout({ width: 393, height: 852 }), 'medium').bottom).toBe(383);
	});

	it('counts a full sheet as resting at its middle', () => {
		expect(mapInsets(panelLayout({ width: 393, height: 852 }), 'large')).toEqual(
			mapInsets(panelLayout({ width: 393, height: 852 }), 'medium')
		);
	});
});
