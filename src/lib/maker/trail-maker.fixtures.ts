//
// Stops, legs and answers for the maker's suites, and the doubles a maker is
// built from there: a router, a height reader and a scheduler that each
// answer when the suite says so.
//

import type { HeightReader, HeightsAnswer } from '#lib/elevation/elevation-loader.ts';
import { pathLengthMeters, type Coordinate } from '#lib/general/geodesy.ts';
import {
	legKey,
	straightRoute,
	type LegPath,
	type LegRoute,
	type SettledSnap,
	type TrailLegEnds,
	type TrailLegRouting
} from '#lib/routing/trail-leg-router.ts';
import type { TrailGraph } from '#lib/routing/trail-graph.ts';
import { stopAt, type TrailStop } from './trail-draft.ts';
import type { Schedule } from './trail-maker.svelte.ts';

/** Points along 47.7° north, a hundredth of a degree of longitude apart, from 12.8° east. */
export function spot(step: number, north = 0): Coordinate {
	return { latitude: 47.7 + north, longitude: 12.8 + step / 100 };
}

/** A stop named `id`, at `spot(step)`. */
export function stopNamed(id: string, step: number): TrailStop {
	return stopAt(id, spot(step));
}

/** A way between a leg's ends, bent `north` degrees north at its middle. */
export function bentWay(ends: TrailLegEnds, north: number): LegPath {
	const coordinates = [
		ends.start,
		{
			latitude: (ends.start.latitude + ends.end.latitude) / 2 + north,
			longitude: (ends.start.longitude + ends.end.longitude) / 2
		},
		ends.end
	];
	return { coordinates, distanceMeters: pathLengthMeters(coordinates) };
}

/** What a router answers about `ends`: a snapped way bent north, with `others` bent further, or `snap` straight. */
export function answerFor(
	ends: TrailLegEnds,
	snap: SettledSnap = { status: 'snapped' },
	others = 0
): LegRoute {
	if (snap.status !== 'snapped') return straightRoute(ends, snap);
	const drawn = bentWay(ends, 0.001);
	return {
		...drawn,
		snap,
		alternatives: Array.from({ length: others }, (_, index) => bentWay(ends, 0.002 * (index + 2)))
	};
}

/** A router that answers when the suite says so, and names the spots the suite names. */
export class ScriptedRouter implements TrailLegRouting {
	readonly asked: TrailLegEnds[] = [];
	readonly names = new Map<string, string>();
	readonly #requests = new Map<
		string,
		{
			readonly answer: PromiseWithResolvers<LegRoute | null>;
			readonly signal: AbortSignal | undefined;
		}
	>();

	route(ends: TrailLegEnds, signal?: AbortSignal): Promise<LegRoute | null> {
		const answer = Promise.withResolvers<LegRoute | null>();
		this.#requests.set(legKey(ends), { answer, signal });
		this.asked.push(ends);
		return answer.promise;
	}

	trailName(point: Coordinate): string | null {
		return this.names.get(nameKey(point)) ?? null;
	}

	/** The graph the suite says the router holds: none until it says. */
	held: TrailGraph | null = null;
	readonly heldAround: (readonly Coordinate[])[] = [];

	graphAround(coordinates: readonly Coordinate[]): TrailGraph | null {
		this.heldAround.push(coordinates);
		return this.held;
	}

	/** How many times the maker had the router forget the squares that failed. */
	failuresForgotten = 0;

	forgetFailures(): void {
		this.failuresForgotten += 1;
	}

	/** Whether the question about `ends` was given up on. */
	wasGivenUpOn(ends: TrailLegEnds): boolean {
		return this.#requests.get(legKey(ends))?.signal?.aborted === true;
	}

	/**
	 * Answers the question about `ends`. Resolves once the maker has taken the
	 * answer in: it awaited the same promise first, so it is resumed first.
	 */
	async answer(ends: TrailLegEnds, route: LegRoute | null = answerFor(ends)): Promise<void> {
		const request = this.#requests.get(legKey(ends));
		if (request === undefined) throw new Error('Nobody asked about that leg.');
		this.#requests.delete(legKey(ends));
		request.answer.resolve(route);
		await request.answer.promise;
	}

	/** Answers every question out, and every one the answers lead to, each as it comes. */
	async answerAll(snap?: SettledSnap): Promise<void> {
		for (let next = this.#oldest(); next !== undefined; next = this.#oldest()) {
			await this.answer(next, answerFor(next, snap));
		}
	}

	#oldest(): TrailLegEnds | undefined {
		return this.asked.find((ends) => this.#requests.has(legKey(ends)));
	}
}

/** A height reader that answers when the suite says so. */
export class ScriptedHeights {
	readonly asked: { readonly coordinates: readonly Coordinate[]; readonly signal?: AbortSignal }[] =
		[];
	#request: PromiseWithResolvers<HeightsAnswer> | null = null;

	readonly read: HeightReader = (coordinates, signal) => {
		this.#request = Promise.withResolvers<HeightsAnswer>();
		this.asked.push({ coordinates, ...(signal === undefined ? {} : { signal }) });
		return this.#request.promise;
	};

	/** Answers the last question with a height at each point from `height`, once the maker has it. */
	async answer(
		height: (point: Coordinate, index: number) => number = (_, index) => 500 + index
	): Promise<void> {
		const asked = this.asked.at(-1);
		await this.#settle({ status: 'read', heights: asked?.coordinates.map(height) ?? [] });
	}

	/** Answers the last question with `answer`, once the maker has it. */
	async #settle(answer: HeightsAnswer): Promise<void> {
		const request = this.#request;
		if (request === null) throw new Error('Nobody asked for heights.');
		this.#request = null;
		request.resolve(answer);
		await request.promise;
	}

	/** Answers the last question with no heights. */
	async fail(): Promise<void> {
		await this.#settle({ status: 'unavailable' });
	}
}

/** A scheduler that runs what it holds when the suite says so. */
export class ManualSchedule {
	readonly #tasks: { readonly task: () => void; readonly delay: number; cancelled: boolean }[] = [];

	readonly schedule: Schedule = (task, delay) => {
		const entry = { task, delay, cancelled: false };
		this.#tasks.push(entry);
		return () => {
			entry.cancelled = true;
		};
	};

	/** The waits not yet run or cancelled, by how long each was for. */
	get waiting(): number[] {
		return this.#tasks.filter((entry) => !entry.cancelled).map((entry) => entry.delay);
	}

	/** Lets every wait run out. */
	elapse(): void {
		const due = this.#tasks.splice(0).filter((entry) => !entry.cancelled);
		for (const { task } of due) task();
	}
}

/** The key `ScriptedRouter.names` holds the name of the way under a spot by. */
export function nameKey({ latitude, longitude }: Coordinate): string {
	return `${String(latitude)},${String(longitude)}`;
}
