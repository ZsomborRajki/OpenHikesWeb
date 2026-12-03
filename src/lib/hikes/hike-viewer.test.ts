import { describe, expect, it } from 'vitest';
import { InMemorySharedHikeSource } from './adapters/in-memory-shared-hike-source.ts';
import { TRAIL_ID, TRAIL_TEXT, WALK_ID, WALK_TEXT } from './hike.fixtures.ts';
import { HikeViewer } from './hike-viewer.svelte.ts';
import type { LoadOutcome, SharedHikeSource } from './shared-hike-source.ts';

/** A source that answers when the suite says so, in whatever order it says. */
class ScriptedSource implements SharedHikeSource {
	readonly #documents = new InMemorySharedHikeSource({
		[WALK_ID]: WALK_TEXT,
		[TRAIL_ID]: TRAIL_TEXT
	});
	readonly #requests = new Map<string, PromiseWithResolvers<LoadOutcome>>();

	load(id: string): Promise<LoadOutcome> {
		const request = Promise.withResolvers<LoadOutcome>();
		this.#requests.set(id, request);
		return request.promise;
	}

	/**
	 * Answers the request for `id`. Resolves once the viewer has taken the
	 * answer in: the viewer awaited the same promise first, so it is resumed
	 * first.
	 */
	async answer(id: string): Promise<void> {
		const request = this.#requests.get(id);
		request?.resolve(await this.#documents.load(id));
		await request?.promise;
	}
}

describe('HikeViewer', () => {
	it('is loading until the hike arrives, then shows it', async () => {
		const source = new ScriptedSource();
		const viewer = new HikeViewer(source);

		void viewer.open(WALK_ID);
		expect(viewer.state).toEqual({ status: 'loading' });

		await source.answer(WALK_ID);
		expect(viewer.state.status === 'shown' && viewer.state.hike.title).toBe('Thumsee Loop');
	});

	it('says why a hike could not be shown', async () => {
		const viewer = new HikeViewer(new InMemorySharedHikeSource());

		await viewer.open('nobodySharedThis000000');

		expect(viewer.state).toEqual({ status: 'failed', problem: 'notFound' });
	});

	it('asks for a link on show, or on its way, once, and for one that failed again', async () => {
		const source = new ScriptedSource();
		const asked: string[] = [];
		const viewer = new HikeViewer({
			load: (id) => {
				asked.push(id);
				return source.load(id);
			}
		});

		void viewer.open(WALK_ID);
		void viewer.open(WALK_ID);
		await source.answer(WALK_ID);
		await viewer.open(WALK_ID);
		const opening = viewer.open('nobodySharedThis000000');
		await source.answer('nobodySharedThis000000');
		await opening;
		const again = viewer.open('nobodySharedThis000000');
		await source.answer('nobodySharedThis000000');
		await again;

		expect(asked).toEqual([WALK_ID, 'nobodySharedThis000000', 'nobodySharedThis000000']);
		expect(viewer.state).toEqual({ status: 'failed', problem: 'notFound' });
	});

	it('keeps to the link opened last, whichever answer comes first', async () => {
		const source = new ScriptedSource();
		const viewer = new HikeViewer(source);

		void viewer.open(WALK_ID);
		void viewer.open(TRAIL_ID);
		await source.answer(TRAIL_ID);
		await source.answer(WALK_ID);

		expect(viewer.state.status === 'shown' && viewer.state.hike.title).toBe(
			'Up to the Kühroint Hut'
		);
	});
});
