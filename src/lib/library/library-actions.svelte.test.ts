import { describe, it, expect, vi } from 'vitest';
import { InMemoryHikeLibrary } from './adapters/in-memory-hike-library.ts';
import { LibraryActions } from './library-actions.svelte.ts';
import { walk, value } from './library.fixtures.ts';

async function setup() {
	const store = new InMemoryHikeLibrary();
	const first = value(await store.save(walk(), null));
	const second = value(await store.save(walk('two'), null));
	const save = vi.fn();
	const actions = new LibraryActions(store, { save }, () => crypto.randomUUID());
	return { store, actions, first, second, save };
}

describe('Library actions', () => {
	it('retains everything for retry after a full disk or collision, including the option to restore as separate copies', async () => {
		const { store, actions, first, second, save } = await setup();
		expect(await actions.remove([first, second])).toBe(true);
		expect(actions.canDelete).toBe(false);
		expect(await actions.remove([first])).toBe(false);
		vi.spyOn(store, 'restore').mockResolvedValueOnce({ ok: false, problem: 'full' });
		await actions.undo();
		expect(actions.problem).toBe('full');
		actions.expire();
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
		const { actions, first } = await setup();
		await actions.remove([first]);
		actions.expire();
		expect(actions.notice).toBe('deleted');
		await actions.undo();
		expect(await actions.remove([first])).toBe(false);
		expect(actions.problem).toBe('conflict');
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
