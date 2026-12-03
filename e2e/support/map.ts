//
// The sketch map, as a test reads it. The one place the suites know how the
// stand-in map is built.
//

import type { Locator, Page } from '@playwright/test';

function map(page: Page): Locator {
	return page.getByRole('region', { name: 'Map' });
}

/** The pin named `name`: "Start", "Finish", "Start and finish", or a place's name. */
export function pin(page: Page, name: string): Locator {
	return map(page).getByRole('img', { name, exact: true });
}

/** The dot a scrub moves along the hike. */
export function highlight(page: Page): Locator {
	return map(page).getByRole('img', { name: 'Position on the hike' });
}

/** The hike's line, drawn in the hiker's color. */
export function hikeLine(page: Page): Locator {
	return map(page).locator('path.sketch-line');
}

/** The stretches of the hike's line drawn in a step of the route scale, in route order. */
export function shadedStretches(page: Page): Locator {
	return map(page).locator('path.sketch-stretch');
}

/** The step of the route scale each shaded stretch is drawn in, in route order. */
export async function stretchShades(page: Page): Promise<string[]> {
	return shadedStretches(page).evaluateAll((paths) =>
		paths.map((path) => /\bsketch-shade-(\w+)/.exec(path.getAttribute('class') ?? '')?.[1] ?? '')
	);
}

/** The color each shaded stretch is drawn in, in route order, as the browser computes it. */
export async function stretchColors(page: Page): Promise<string[]> {
	return shadedStretches(page).evaluateAll((paths) =>
		paths.map((path) => getComputedStyle(path).stroke)
	);
}

/** The edge round a line drawn in the route scale, which is dark where a plain line's is not. */
export function shadedCasing(page: Page): Locator {
	return map(page).locator('path.sketch-casing-shaded');
}
