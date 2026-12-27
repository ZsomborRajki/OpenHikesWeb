//
// The elevation chart, as a test reads it. The one place the suites know how
// its colors are drawn.
//

import type { Locator, Page } from '@playwright/test';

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

/** The color the profile is drawn in where no band colors it, as the browser computes it. */
export async function plainChartColor(
	page: Page,
	subject: 'hike' | 'trail' = 'hike'
): Promise<string> {
	const line = page
		.getByRole('slider', { name: 'Position along the ' + subject })
		.locator('path.line');
	return line.evaluate((path) => getComputedStyle(path).stroke);
}

/** The casing under the profile in its own color, drawn only where the panel would swallow the color. */
export function plainChartCasing(page: Page): Locator {
	return page.getByRole('slider', { name: 'Position along the hike' }).locator('path.plain-casing');
}
