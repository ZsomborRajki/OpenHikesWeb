//
// The Trail card's bars, as a test reads them. The one place the suites know
// how a breakdown's bar is drawn.
//

import type { Page } from '@playwright/test';

/** One segment of a breakdown's bar: its share of the bar's width, and its color. */
interface Segment {
	readonly share: number;
	readonly color: string;
}

/** The segments of the bar named `name`, "Surface breakdown", left to right. */
export async function barSegments(page: Page, name: string): Promise<Segment[]> {
	return page.getByRole('img', { name, exact: true }).evaluate((bar) => {
		const width = bar.getBoundingClientRect().width;
		return [...bar.children].map((segment) => ({
			share: segment.getBoundingClientRect().width / width,
			color: getComputedStyle(segment).backgroundColor
		}));
	});
}
