import { describe, it, expect, vi } from 'vitest';
import { routePieceRanges } from '#lib/hikes/route.ts';
import { WALK_ID } from '#lib/hikes/hike.fixtures.ts';
import type { HikeLibrary, LibraryHike } from './hike-library.ts';
import { walk, value } from './library.fixtures.ts';

export function describeLibrary(name: string, make: () => HikeLibrary) {
	describe(name, () => {
		it('deletes and restores a whole selection or nothing, preserving random addresses and renewing revisions', async () => {
			const store = make();
			const first = value(await store.save(walk(), null));
			const second = value(await store.save(walk('two'), null));
			const latest = value(await store.save({ ...walk('two'), notes: 'Clouds' }, second.revision));
			expect(latest.address).toBe(second.address);
			expect(latest.notes).toBe('Clouds');
			expect(latest.placeNames).toEqual(walk().places.map((p) => p.name));
			expect(value(await store.open(first.address)).hike).toEqual(walk());
			expect(await store.open(first.id)).toEqual({ ok: false, problem: 'missing' });
			const conflict = { ok: false, problem: 'conflict' };
			expect(await store.removeMany([first, second])).toEqual(conflict);
			expect(value(await store.list())).toEqual([first, latest]);
			const removed = value(await store.removeMany([first, latest]));
			const replacement = value(await store.save(walk('two'), null));
			expect(await store.restore(removed)).toEqual(conflict);
			expect(value(await store.list())).toEqual([replacement]);
			expect(await store.restore([{ hike: walk(), address: replacement.address }])).toEqual(
				conflict
			);
			expect(await store.restore([{ hike: walk(), address: 'bad' }])).toEqual({
				ok: false,
				problem: 'invalid'
			});
			expect(
				await store.restore([{ hike: { ...walk(), title: '' }, address: first.address }])
			).toEqual({ ok: false, problem: 'invalid' });
			value(await store.remove(replacement.id, replacement.revision));
			value(await store.restore(removed));
			expect(value(await store.open(first.address)).hike).toEqual(walk());
			expect(value(await store.open(second.address)).hike.notes).toBe('Clouds');
			expect(await store.removeMany([first])).toEqual(conflict);
		});
		it('checks versions of skipped rows inside the same restore transaction', async () => {
			const store = make();
			const old = value(await store.save(walk(), null));
			const latest = value(await store.save({ ...walk(), title: 'Changed' }, old.revision));
			const add = [{ hike: walk('added'), address: crypto.randomUUID() }];
			expect(await store.restore(add, [old])).toEqual({ ok: false, problem: 'conflict' });
			expect(value(await store.list())).toEqual([latest]);
			value(await store.restore(add, [latest]));
			expect(value(await store.load(old.id)).revision).toBe(latest.revision);
			expect(value(await store.list())).toHaveLength(2);
		});
		it('keeps the original times, pauses, measurements and places after a rename', async () => {
			const store = make();
			const hike = walk();
			const { revision } = value(await store.save(hike, null));
			const changed = { ...hike, title: 'My lake' };
			const updated = value(await store.save(changed, revision));
			expect(updated.revision).not.toBe(revision);
			expect(value(await store.load(hike.id))).toEqual({
				hike: changed,
				revision: updated.revision
			});
			expect(value(await store.list())).toEqual([updated]);
		});
		it('lists only bounded outlines, with a gap even when the pause fell between samples', async () => {
			const store = make();
			const route = Array.from({ length: 1001 }, (_, i) => ({
				latitude: 11,
				longitude: i / 100,
				startsSegment: i === 2,
				seconds: i,
				elevation: i
			}));
			const hike = { ...walk(), route };
			value(await store.save(hike, null));
			const [row] = value(await store.list());
			expect(row).not.toHaveProperty('route');
			expect(row).not.toHaveProperty('analysis');
			expect(row?.outline).toHaveLength(96);
			expect(row?.outline[0]).toEqual({ latitude: 11, longitude: 0 });
			expect(row?.outline[2]?.startsSegment).toBe(true);
			expect(row?.outline.at(-1)).toEqual({ latitude: 11, longitude: 10 });
			expect(value(await store.load(hike.id)).hike).toEqual(hike);
		});
		it('keeps drawable pairs when pauses outnumber the outline budget', async () => {
			const route = Array.from({ length: 500 }, (_, i) => ({
				latitude: 11,
				longitude: i / 100,
				startsSegment: i % 2 === 0
			}));
			const { outline } = value(await make().save({ ...walk(), route }, null));
			expect(outline).toHaveLength(96);
			const pieces = routePieceRanges(outline);
			expect(pieces).toHaveLength(48);
			for (const { start, end } of pieces) {
				expect(end - start).toBe(2);
				expect(outline[start]?.longitude).toBeCloseTo(Number(outline[start + 1]?.longitude) - 0.01);
			}
		});
		it('isolates observers after committing edits and removals', async () => {
			const store = make();
			const failed = store.subscribe(() => {
				throw new Error('Observer failed');
			});
			const working = vi.fn();
			const stop = store.subscribe(working);
			const saved = value(await store.save(walk(), null));
			value(await store.remove(saved.id, saved.revision));
			expect(working).toHaveBeenCalledTimes(2);
			failed();
			stop();
		});
		it('keeps separate copies of every source and leaves a shared walk without a clock', async () => {
			const store = make();
			const sources: LibraryHike['source'][] = [
				{ kind: 'maker' },
				{ kind: 'trail', relationId: 40 },
				{ kind: 'link', linkId: WALK_ID }
			];
			for (const [index, source] of sources.entries()) {
				const hike = { ...walk(String(index)), source, analysis: null, startsAt: null };
				const saved = value(await store.save(hike, null));
				expect(saved.source).toEqual(source);
				expect(value(await store.load(saved.id)).hike).toEqual(hike);
			}
			expect(value(await store.list())).toHaveLength(3);
		});
		it('keeps exactly one concurrent change and refuses stale deletion or recreation', async () => {
			const store = make();
			const hike = walk();
			const initial = value(await store.save(hike, null));
			const conflict = { ok: false, problem: 'conflict' };
			expect(await store.save(hike, null)).toEqual(conflict);
			const results = await Promise.all(
				['One', 'Two'].map((title) => store.save({ ...hike, title }, initial.revision))
			);
			expect(results.filter((result) => !result.ok)).toEqual([conflict]);
			const [winner] = value(await store.list());
			expect(winner?.title).toBe(value(await store.load(hike.id)).hike.title);
			expect(await store.remove(hike.id, initial.revision)).toEqual(conflict);
			const latest = value(await store.load(hike.id));
			value(await store.remove(hike.id, latest.revision));
			expect(await store.save(hike, latest.revision)).toEqual(conflict);
			expect(await store.load(hike.id)).toEqual({ ok: false, problem: 'missing' });
			expect(value(await store.list())).toEqual([]);
		});
		it('notifies only committed changes while subscribed', async () => {
			const store = make();
			const changed = vi.fn();
			const stop = store.subscribe(changed);
			const first = value(await store.save(walk(), null));
			value(await store.save(walk('other'), null));
			expect(await store.save({ ...walk(), date: '2026-02-31' }, first.revision)).toEqual({
				ok: false,
				problem: 'invalid'
			});
			value(await store.remove(first.id, first.revision));
			expect(changed).toHaveBeenCalledTimes(3);
			stop();
			value(await store.save(walk(), null));
			expect(changed).toHaveBeenCalledTimes(3);
			expect(value(await store.load('other')).hike).toEqual(walk('other'));
		});
		it('snapshots input and output so changes have to be saved', async () => {
			const store = make();
			const hike = walk();
			const pending = store.save(hike, null);
			Object.assign(hike.figures, { distanceMeters: 2 });
			const saved = value(await pending);
			Object.assign(saved.figures, { distanceMeters: 3 });
			const opened = value(await store.load(hike.id));
			Object.assign(opened.hike.figures, { distanceMeters: 4 });
			expect(value(await store.load(hike.id)).hike).toEqual(walk());
		});
	});
}
