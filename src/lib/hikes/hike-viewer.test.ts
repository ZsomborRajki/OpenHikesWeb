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
	 * Answers the request for `id`, as the documents do or with `outcome`.
	 * Resolves once the viewer has taken the
	 * answer in: the viewer awaited the same promise first, so it is resumed
	 * first.
	 */
	async answer(id: string, outcome?: LoadOutcome): Promise<void> {
		const request = this.#requests.get(id);
		request?.resolve(outcome ?? (await this.#documents.load(id)));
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

	it('joins the ask out for a link on its way, and asks again for one that failed', async () => {
		const source = new ScriptedSource();
		const asked: string[] = [];
		const viewer = new HikeViewer({
			load: (id) => {
				asked.push(id);
				return source.load(id);
			}
		});

		const first = viewer.open(WALK_ID);
		const joined = viewer.open(WALK_ID);
		await source.answer(WALK_ID);
		await Promise.all([first, joined]);
		const opening = viewer.open('nobodySharedThis000000');
		await source.answer('nobodySharedThis000000');
		await opening;
		const again = viewer.open('nobodySharedThis000000');
		await source.answer('nobodySharedThis000000');
		await again;

		expect(asked).toEqual([WALK_ID, 'nobodySharedThis000000', 'nobodySharedThis000000']);
		expect(viewer.state).toEqual({ status: 'failed', problem: 'notFound' });
	});

	it('waits for confirmation on every visit and withholds an unverified hike offline', async () => {
		const source = new ScriptedSource();
		const viewer = new HikeViewer(source);
		const opening = viewer.open(WALK_ID);
		await source.answer(WALK_ID);
		await opening;

		const visit = viewer.open(WALK_ID);
		expect(viewer.state.status).toBe('loading');
		await source.answer(WALK_ID);
		await visit;
		expect(viewer.state.status).toBe('shown');
		const offline = viewer.open(WALK_ID);
		await source.answer(WALK_ID, { ok: false, problem: 'unavailable' });
		await offline;

		expect(viewer.state).toEqual({ status: 'failed', problem: 'unavailable' });
		const stale = viewer.open(WALK_ID);
		viewer.leave();
		await source.answer(WALK_ID);
		await stale;
		expect(viewer.state.status).toBe('loading');
	});

	it('shows a link on show as stopped once a visit finds it stopped', async () => {
		const source = new ScriptedSource();
		const viewer = new HikeViewer(source);
		const opening = viewer.open(WALK_ID);
		await source.answer(WALK_ID);
		await opening;

		const visit = viewer.open(WALK_ID);
		await source.answer(WALK_ID, { ok: false, problem: 'notFound' });
		await visit;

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
