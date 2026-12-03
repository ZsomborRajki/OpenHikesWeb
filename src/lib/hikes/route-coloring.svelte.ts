//
// What the reader has chosen to color a hike's line by: the *Color By*
// control, which the iOS app keeps as one setting for every hike.
//
// The site keeps nothing, so the choice lasts as long as the page: the app
// builds one when it starts, and it holds from one hike to the next until the
// page is closed. Steepness first, as in the app, because every hike with
// heights has an answer at once.
//

import type { RouteColoring } from './route-shading.ts';

export class RouteColoringChoice {
	#chosen = $state<RouteColoring>('elevation');

	get chosen(): RouteColoring {
		return this.#chosen;
	}

	choose(coloring: RouteColoring): void {
		this.#chosen = coloring;
	}
}
