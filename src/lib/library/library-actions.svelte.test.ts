import { describe, it, expect, vi } from 'vitest';
import { InMemoryHikeLibrary } from './adapters/in-memory-hike-library.ts';
import { LibraryActions } from './library-actions.svelte.ts';
import { walk, value } from './library.fixtures.ts';

async function setup() {
	const store = new InMemoryHikeLibrary();
	const first = value(await store.save(walk(), null));
	const second = value(await store.save(walk('two'), null));
	const save = vi.fn();
	const clock = { now: 1 };
	const tasks: (() => void)[] = [];
	const cancel = vi.fn();
	const actions = new LibraryActions(
		store,
		{ save },
		() => crypto.randomUUID(),
		() => clock.now,
		(task) => {
			tasks.push(task);
			return cancel;
		}
	);
	return { store, actions, first, second, save, clock, tasks, cancel };
}

describe('Library actions', () => {
	it('retains everything for retry after a full disk or collision, including the option to restore as separate copies', async () => {
		const { store, actions, first, second, save, clock, tasks } = await setup();
		expect(await actions.remove([first, second])).toBe(true);
		expect(actions.canDelete).toBe(false);
		expect(await actions.remove([first])).toBe(false);
		vi.spyOn(store, 'restore').mockResolvedValueOnce({ ok: false, problem: 'full' });
		await actions.undo();
		expect(actions.problem).toBe('full');
		clock.now += 11000;
		tasks[0]?.();
		expect(actions.removed).toBe(2);
		actions.downloadRemoved();
		expect(save).toHaveBeenCalledOnce();
		const third = value(await store.save({ ...walk(), title: 'Other' }, null));
		await actions.undo();
		expect(actions.problem).toBe('conflict');
		expect(actions.recovery).toBe(true);
		expect(value(await store.list())).toEqual([third]);
		await actions.undo(true);
		expect(actions.notice).toBe('restored');
		expect(actions.removed).toBe(0);
		expect(value(await store.list())).toHaveLength(3);
	});
	it('expires only an unclaimed deletion and refuses a stale selection', async () => {
		const { actions, first, clock, tasks } = await setup();
		await actions.remove([first]);
		clock.now += 11000;
		tasks[0]?.();
		expect(actions.notice).toBe('deleted');
		await actions.undo();
		expect(await actions.remove([first])).toBe(false);
		expect(actions.problem).toBe('conflict');
	});
	it('checks the deadline even before a delayed callback, and ignores old timers', async () => {
		const { actions, first, second, clock, tasks, cancel } = await setup();
		await actions.remove([first]);
		tasks[0]?.();
		expect(tasks).toHaveLength(2);
		clock.now += 10000;
		await actions.undo();
		expect(cancel).toHaveBeenCalledOnce();
		expect(actions.notice).toBe('deleted');
		await actions.remove([second]);
		tasks[1]?.();
		expect(actions.removed).toBe(1);
		await actions.undo();
		expect(actions.notice).toBe('restored');
	});
	it('rejects a batch if a selected hike changes while a later hike is loading', async () => {
		const { actions, store, first, second, save } = await setup();
		const load = store.load.bind(store);
		const readingSecond = Promise.withResolvers<undefined>();
		const releaseSecond = Promise.withResolvers<undefined>();
		vi.spyOn(store, 'load').mockImplementation(async (id) => {
			if (id === second.id) {
				readingSecond.resolve(undefined);
				await releaseSecond.promise;
			}
			return load(id);
		});
		const download = actions.download([first, second]);
		await readingSecond.promise;
		value(await store.save({ ...walk(), title: 'Edited during export' }, first.revision));
		releaseSecond.resolve(undefined);
		await download;
		expect(actions.problem).toBe('conflict');
		expect(actions.notice).toBeNull();
		expect(actions.busy).toBe(false);
		expect(save).not.toHaveBeenCalled();
	});
	it('exports one file per request and refuses stale or missing rows before writing', async () => {
		const { actions, store, first, second, save } = await setup();
		const download = actions.download([first]);
		expect(actions.busy).toBe(true);
		await actions.download([second]);
		await download;
		expect(save).toHaveBeenCalledWith(expect.objectContaining({ mimeType: 'application/gpx+xml' }));
		await actions.download([first, second]);
		expect(actions.notice).toBe('download');
		value(await store.save(walk('two'), second.revision));
		await actions.download([first, second]);
		expect(actions.problem).toBe('conflict');
		value(await store.remove(first.id, first.revision));
		await actions.download([first]);
		expect(actions.problem).toBe('missing');
		expect(save).toHaveBeenCalledTimes(2);
		save.mockImplementation(() => {
			throw new Error();
		});
		await actions.download(value(await store.list()));
		expect(actions.problem).toBe('unavailable');
	});
});
