//
// The elevation chart, as a test reads it. The one place the suites know how
// its colors are drawn.
//

import type { Page } from '@playwright/test';

/**
 * The color of each band the chart's profile is drawn in, left to right, as
 * the browser computes it. None when the profile is drawn in its own color.
 */
export async function chartBandColors(page: Page): Promise<string[]> {
	const stops = page.getByRole('slider', { name: 'Position along the hike' }).locator('stop');
	// Two stops a band, at its start and at its end, in the band's color.
	return stops.evaluateAll((found) =>
		found.filter((_, index) => index % 2 === 0).map((stop) => getComputedStyle(stop).stopColor)
	);
}
