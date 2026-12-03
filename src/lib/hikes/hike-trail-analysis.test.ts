import { describe, expect, it } from 'vitest';
import type { Coordinate } from '#lib/general/geodesy.ts';
import type { TrailGraphLoad } from '#lib/routing/trail-graph-loader.ts';
import { goldenGraphReader } from '#lib/routing/trail-graph-square.fixtures.ts';
import { aHike, TRAIL_TEXT } from './hike.fixtures.ts';
import type { TrailGraphReader } from './hike-trail.ts';
import { HikeTrailAnalysis } from './hike-trail-analysis.svelte.ts';

const WALK = aHike().route;
const TRAIL = aHike({}, TRAIL_TEXT).route;

/** A read of the trail graph that waits for the suite, and what it was handed. */
interface HeldRead {
	readonly coordinates: readonly Coordinate[];
	readonly signal: AbortSignal | undefined;
	readonly answer: PromiseWithResolvers<TrailGraphLoad>;
}

/** Reads the golden squares, but only when the suite says so, in whatever order it says. */
class ScriptedReader {
	readonly #golden = goldenGraphReader();
	readonly reads: HeldRead[] = [];

	readonly read: TrailGraphReader = (coordinates, signal) => {
		const answer = Promise.withResolvers<TrailGraphLoad>();
		this.reads.push({ coordinates, signal, answer });
		return answer.promise;
	};

	/**
	 * Answers read `index` from the golden squares, and settles once the
	 * measurement waiting on it has taken the answer in.
	 */
	async answer(index: number, measured: Promise<void>): Promise<void> {
		const read = this.reads[index];
		read?.answer.resolve(await this.#golden(read.coordinates));
		await measured;
	}
}

describe('HikeTrailAnalysis', () => {
	it('is measuring until the squares arrive, then holds what they say of the hike', async () => {
		const reader = new ScriptedReader();
		const trail = new HikeTrailAnalysis(reader.read);

		const measured = trail.measure(WALK);
		expect(trail.measurement).toEqual({ status: 'measuring' });

		await reader.answer(0, measured);
		const { measurement } = trail;
		expect(measurement.status === 'measured' && measurement.analysis.difficultyRuns).toHaveLength(
			6
		);
	});

	it('has no answer when a square under the hike cannot be read', async () => {
		const trail = new HikeTrailAnalysis(
			goldenGraphReader({ 'routing/12/2195/1430': 'unavailable' })
		);

		await trail.measure(TRAIL);

		expect(trail.measurement).toEqual({ status: 'unavailable' });
	});

	it('has no answer, and does not reject, when reading the squares throws', async () => {
		const trail = new HikeTrailAnalysis(() => Promise.reject(new Error('A fault.')));

		await trail.measure(WALK);

		expect(trail.measurement).toEqual({ status: 'unavailable' });
	});

	it('gives up on the hike measured before, and keeps to the one measured last', async () => {
		const reader = new ScriptedReader();
		const trail = new HikeTrailAnalysis(reader.read);

		const first = trail.measure(WALK);
		const second = trail.measure(TRAIL);
		expect(reader.reads[0]?.signal?.aborted).toBe(true);
		expect(reader.reads[1]?.signal?.aborted).toBe(false);
		await reader.answer(1, second);
		await reader.answer(0, first);

		const { measurement } = trail;
		expect(
			measurement.status === 'measured' && measurement.analysis.surface?.totalMeters
		).toBeCloseTo(3206.04, 2);
	});

	it('measures afresh each time it is asked', async () => {
		const reader = new ScriptedReader();
		const trail = new HikeTrailAnalysis(reader.read);
		await reader.answer(0, trail.measure(WALK));

		const again = trail.measure(WALK);

		expect(trail.measurement).toEqual({ status: 'measuring' });
		await reader.answer(1, again);
		expect(trail.measurement.status).toBe('measured');
	});
});
