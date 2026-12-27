//
// The trail under the shared hike on show, measured once each time a hike is
// opened: the iOS app's `HikeTrailAnalysis`, without the storing. The app
// keeps its first measurement on the hike; the site keeps nothing, and a
// hike's link is opened rarely enough that measuring it again costs little
// the browser's cache has not already saved.
//
// Nothing here fails out loud. What cannot be measured is `unavailable`, and
// the screens that would show it say nothing, as the app's do.
//

import { measureTrail, type TrailGraphReader, type TrailMeasurement } from './hike-trail.ts';
import type { RoutePoint } from './route.ts';

const MEASURING: TrailMeasurement = { status: 'measuring' };
const UNAVAILABLE: TrailMeasurement = { status: 'unavailable' };

export class HikeTrailAnalysis {
	readonly #read: TrailGraphReader;
	#measurement = $state.raw<TrailMeasurement>(MEASURING);
	/** Cancels the measurement under way, so a newer one is never answered by an older. */
	#controller: AbortController | null = null;

	constructor(read: TrailGraphReader) {
		this.#read = read;
	}

	stop(): void {
		this.#controller?.abort();
	}

	get measurement(): TrailMeasurement {
		return this.#measurement;
	}

	/**
	 * Measures the trail under `route`, giving up on any measurement still
	 * under way, whose answer is never taken. Settles once the answer is in,
	 * and never rejects.
	 */
	async measure(route: readonly RoutePoint[]): Promise<void> {
		this.#controller?.abort();
		const controller = new AbortController();
		this.#controller = controller;
		this.#measurement = MEASURING;
		const analysis = await measureTrail(route, this.#read, controller.signal).catch(() => null);
		if (controller.signal.aborted) return;
		this.#controller = null;
		this.#measurement = analysis === null ? UNAVAILABLE : { status: 'measured', analysis };
	}
}
