import { describe, expect, it } from 'vitest';
import { tintLegibility } from './tint-legibility.ts';

describe('a hike’s own color on the panel', () => {
	it('finds white lost on the light panel, and read on the dark one', () => {
		expect(tintLegibility('#FFFFFF')).toEqual({ isFaintOnLight: true, isFaintOnDark: false });
	});

	it('finds black lost on the dark panel, and read on the light one', () => {
		expect(tintLegibility('#000000')).toEqual({ isFaintOnLight: false, isFaintOnDark: true });
	});

	it('finds a yellow the app could hand out lost on the light panel, as the scale’s is', () => {
		expect(tintLegibility('#D9CD4C').isFaintOnLight).toBe(true);
	});

	it('finds the walk’s green read on the light panel, and too dark for the dark one', () => {
		expect(tintLegibility('#1B7F3B')).toEqual({ isFaintOnLight: false, isFaintOnDark: true });
	});

	it('finds a middle color read on either', () => {
		expect(tintLegibility('#E0457B')).toEqual({ isFaintOnLight: false, isFaintOnDark: false });
	});

	it('finds a tint that is no color lost nowhere', () => {
		expect(tintLegibility('magenta')).toEqual({ isFaintOnLight: false, isFaintOnDark: false });
	});
});
