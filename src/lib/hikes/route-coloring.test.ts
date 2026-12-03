import { describe, expect, it } from 'vitest';
import { RouteColoringChoice } from './route-coloring.svelte.ts';

describe('RouteColoringChoice', () => {
	it('colors by steepness until something else is chosen, as the app does', () => {
		expect(new RouteColoringChoice().chosen).toBe('elevation');
	});

	it('holds what was chosen', () => {
		const choice = new RouteColoringChoice();

		choice.choose('off');

		expect(choice.chosen).toBe('off');
	});
});
