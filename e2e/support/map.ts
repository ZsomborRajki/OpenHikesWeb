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
