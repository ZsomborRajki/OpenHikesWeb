import { describe, expect, it } from 'vitest';
import { UnitSettings } from './unit-settings.svelte.ts';

describe('the page’s units', () => {
	it('changes either preference independently without changing the next page', () => {
		const page = new UnitSettings('en-GB');
		expect(page.format.road).toBe('uk');
		page.chooseDistance('metric');
		page.chooseTemperature('fahrenheit');
		expect(page.format.road).toBe('metric');
		expect(page.format.degrees).toBe('fahrenheit');
		expect(new UnitSettings('en-GB').format.degrees).toBe('celsius');
		page.chooseDistance('us');
		page.chooseTemperature('celsius');
		page.chooseDistance('unknown');
		page.chooseTemperature('unknown');
		expect(page.distance).toBe('us');
		expect(page.temperature).toBe('celsius');
		page.chooseDistance('uk');
		expect(page.distance).toBe('uk');
		page.chooseDistance('auto');
		page.chooseTemperature('auto');
		expect(page.format.road).toBe('uk');
		expect(page.format.degrees).toBe('celsius');
	});
});
