import { describe, it, expect, vi } from 'vitest';
import { InMemoryHikeLibrary } from './adapters/in-memory-hike-library.ts';
import { LibraryList } from './library-list.svelte.ts';
import { walk, value } from './library.fixtures.ts';
import type { Result, Summary } from './hike-library.ts';
describe('Library list', () => {
	it('retains the filter and order while away and clears picks on a new question', () => {
		const store = new InMemoryHikeLibrary();
		const list = new LibraryList(store);
		list.filter('ridge');
		list.sort('name');
		list.toggle('one', 'revision');
		list.toggle('two', 'revision');
		list.toggle('two', 'revision');
		const stop = list.watch();
		stop();
		expect(list.query).toBe('ridge');
		expect(list.order).toBe('name');
		expect(list.selected.size).toBe(1);
		list.filter('lake');
		expect(list.selected.size).toBe(0);
		const fresh = new LibraryList(store);
		expect(fresh.order).toBe('newest');
		expect(fresh.query).toBe('');
	});
	it('updates while open, keeping a newer answer despite old or failed reads', async () => {
		const store = new InMemoryHikeLibrary();
		const list = new LibraryList(store);
		const stop = list.watch();
		const saved = value(await store.save(walk(), null));
		await vi.waitFor(() => expect(list.rows).toEqual([saved]));
		const stale = Promise.withResolvers<Result<Summary[]>>();
		const reads = vi
			.spyOn(store, 'list')
			.mockReturnValueOnce(stale.promise)
			.mockResolvedValueOnce({ ok: false, problem: 'blocked' });
		const late = list.refresh();
		await list.refresh();
		expect(list.problem).toBe('blocked');
		expect(list.rows).toEqual([saved]);
		stale.resolve({ ok: true, value: [] });
		await late;
		expect(list.rows).toEqual([saved]);
		await list.refresh();
		expect(list.problem).toBeNull();
		stop();
		reads.mockClear();
		value(await store.remove(saved.id, saved.revision));
		expect(reads).not.toHaveBeenCalled();
	});
});
