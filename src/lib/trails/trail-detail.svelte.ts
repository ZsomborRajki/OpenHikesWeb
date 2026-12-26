import type { HeightReader } from '#lib/elevation/elevation-loader.ts';
import {
	climbOf,
	heightsAlong,
	lineHeights,
	sampleIndexes,
	type LineHeights
} from '#lib/elevation/line-elevation.ts';
import type { HikeTrailAnalysis } from '#lib/hikes/hike-trail-analysis.svelte.ts';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import { walkingTimeSeconds } from '#lib/hikes/walking-time.ts';
import type { Answer, CuratedTrail } from './trail-cell-library.ts';
import type { TrailAddress } from './trail-address.ts';

type Read = (address: TrailAddress, signal: AbortSignal) => Promise<Answer>;
type State =
	| { readonly status: 'loading' | 'gone' | 'unavailable' }
	| { readonly status: 'shown'; readonly trail: CuratedTrail };

// One visit owns both measurements. Either can finish first and the line
// remains usable when the other one fails.
export class TrailDetail {
	readonly #read: Read;
	readonly #heights: HeightReader;
	readonly #analysis: HikeTrailAnalysis;
	#request?: AbortController;
	#state = $state.raw<State>({ status: 'loading' });
	#failed = $state(false);
	get elevationFailed() {
		return this.#failed;
	}
	#samples = $state.raw<LineHeights | null>();
	readonly #line = $derived(
		this.#state.status === 'shown' ? measuredLine(this.#state.trail, this.#samples) : null
	);

	constructor(read: Read, heights: HeightReader, analysis: HikeTrailAnalysis) {
		this.#read = read;
		this.#heights = heights;
		this.#analysis = analysis;
	}

	get state() {
		return this.#state;
	}
	get line() {
		return this.#line;
	}
	get elevation() {
		return this.#samples === undefined
			? 'loading'
			: this.#samples === null
				? 'unavailable'
				: 'shown';
	}
	get measurement() {
		return this.#analysis.measurement;
	}

	async open(address: TrailAddress, listed?: CuratedTrail): Promise<void> {
		this.stop();
		const request = new AbortController();
		this.#request = request;
		const { signal } = request;
		this.#state = { status: 'loading' };
		this.#samples = undefined;
		this.#failed = false;
		let trail = listed;
		if (!trail) {
			try {
				const answer = await this.#read(address, signal);
				if (signal.aborted) return;
				trail = answer.status === 'unavailable' ? undefined : answer.trails[0];
				if (!trail) {
					this.#state = { status: answer.status === 'whole' ? 'gone' : 'unavailable' };
					return;
				}
			} catch {
				if (!signal.aborted) this.#state = { status: 'unavailable' };
				return;
			}
		}
		this.#state = { status: 'shown', trail };
		await Promise.all([this.#measureHeights(trail, signal), this.#analysis.measure(trail.route)]);
	}

	async #measureHeights({ route }: CuratedTrail, signal: AbortSignal): Promise<void> {
		const indexes = sampleIndexes(route.length);
		try {
			const answer = await this.#heights(
				indexes.flatMap((i) => route[i] ?? []),
				signal
			);
			if (signal.aborted) return;
			this.#failed = answer.status === 'unavailable';
			this.#samples = answer.status === 'read' ? lineHeights(route, indexes, answer.heights) : null;
		} catch {
			if (!signal.aborted) {
				this.#failed = true;
				this.#samples = null;
			}
		}
	}

	stop(): void {
		this.#request?.abort();
		this.#analysis.stop();
	}
}

function measuredLine(trail: CuratedTrail, samples: LineHeights | null | undefined) {
	const distanceMeters = routeLengthMeters(trail.route);
	const climb = samples ? climbOf(samples) : null;
	const heights = samples && heightsAlong(samples, trail.route);
	return {
		title: trail.name,
		notes: null,
		places: [],
		tint: null,
		startsAt: null,
		route: heights
			? trail.route.map((point, index) => ({ ...point, elevation: heights[index] }))
			: trail.route,
		figures: {
			distanceMeters,
			...(climb ?? {
				ascentMeters: null,
				descentMeters: null,
				highestMeters: null,
				lowestMeters: null
			}),
			durationSeconds: null,
			movingSeconds: null,
			estimatedSeconds: walkingTimeSeconds(
				distanceMeters,
				climb?.ascentMeters,
				climb?.descentMeters
			)
		}
	};
}
