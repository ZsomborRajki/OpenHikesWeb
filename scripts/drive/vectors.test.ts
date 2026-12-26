import { describe, it, expect } from 'vitest';
import { changed, merge } from './vectors.ts';
import { golden as data, replay } from './vectors.fixtures.ts';

describe('Android format 1 synthetic records', () => {
	it('recomputes every vector, part order, digest and value from the Android inputs', () => {
		expect(replay()).toStrictEqual(data);
	});
	it.each([false, true])(
		'resolves both input orders and ignores retries (reverse %s)',
		(reverse) => {
			const {
				initial,
				name,
				style,
				otherName,
				delete: removed,
				collision,
				joined,
				survivor,
				sameField,
				finalDelete
			} = data;
			const join = (...items: (typeof initial)[]) => merge(...(reverse ? items.reverse() : items));
			expect(join(initial, name, style)).toStrictEqual(joined);
			expect(join(name, otherName)).toStrictEqual(sameField);
			expect(join(name, removed, initial)).toStrictEqual(survivor);
			expect(join(removed, initial)).toStrictEqual(removed);
			expect(join(finalDelete, removed, initial, survivor, name)).toStrictEqual(finalDelete);
			expect(join(joined, style, name, initial, joined)).toStrictEqual(joined);
			expect(() => join(name, collision)).toThrow('Conflicting walk IDs');
		}
	);
	it.each([false, true])(
		'keeps unseen writes across compaction and retries (reverse %s)',
		(reverse) => {
			const {
				cold,
				same,
				fountain,
				equal,
				different,
				dropCold,
				dropFountain,
				keepCold,
				keepSame,
				keepFountain,
				clear,
				renamed
			} = data;
			const check = (expected: typeof cold, ...records: (typeof cold)[]) => {
				if (reverse) records.reverse();
				expect(merge(...records)).toStrictEqual(expected);
				expect(merge(...records, ...records)).toStrictEqual(expected);
				expect(merge(expected, ...records, expected)).toStrictEqual(expected);
			};
			check(equal, cold, same);
			check(different, cold, fountain);
			check(keepSame, equal, dropCold);
			check(keepSame, cold, same, dropCold);
			check(keepCold, different, dropFountain);
			check(keepCold, cold, fountain, dropFountain);
			check(keepFountain, different, dropCold);
			check(keepFountain, cold, fountain, dropCold);
			check(data.combined, cold, same, fountain);
			check(data.combined, equal, fountain);
			check(data.revealed, data.combined, dropFountain);
			expect(data.revealed.version.places).toStrictEqual(equal.version.places);
			check(clear, clear, different, cold, fountain);
			check(renamed, renamed, different, cold, fountain);
			expect(renamed.version.places).toStrictEqual(different.version.places);
			expect(clear.version.places).toBeUndefined();
			expect(clear.hike?.places).toBeUndefined();
			expect(different.hike).toStrictEqual(fountain.hike);
			expect(keepCold.hike).toStrictEqual(cold.hike);
			expect(keepSame.version.places).toStrictEqual(same.version.places);
			expect(keepFountain.hike).toStrictEqual(fountain.hike);
		}
	);
	it('keeps concurrent changes to other places and the auto-follow setting', () => {
		const { saved, fewer, added, places, resumed } = data;
		expect(merge(added, fewer, saved, added)).toStrictEqual(places);
		expect(places.hike?.places?.map(({ id }) => id)).toEqual(['hut', 'bench']);
		expect(places.hike?.autoFollowEnabled).toBe(false);
		expect(resumed.hike?.autoFollowEnabled).toBeUndefined();
		expect(resumed.version.places).toStrictEqual(places.version.places);
		expect(resumed.version.parts.FOLLOW?.digest).toBe(saved.version.parts.FOLLOW?.digest);
		expect(merge(places, resumed, added)).toStrictEqual(resumed);
	});
	it('uses the preferred list order then appends missing IDs in order', () => {
		const { more, reordered, sorted } = data;
		expect(merge(more, reordered, more)).toStrictEqual(sorted);
		expect(sorted.hike?.places?.map(({ id }) => id)).toEqual(['bench', 'hut', 'arch', 'well']);
	});
	it('keeps the shorter recording with its trail and the other new walk', () => {
		const { recording, trimmed, walked, recorded } = data;
		expect(merge(walked, trimmed, recording, walked)).toStrictEqual(recorded);
		expect(recorded.hike?.route).toStrictEqual(trimmed.hike?.route);
		expect(recorded.hike?.walks?.map(({ distanceMeters }) => distanceMeters)).toEqual([36, 10]);
	});
	it('keeps the place when a concurrent rename meets a whole-hike tombstone', () => {
		const { spring, ridge, tombstone, retained } = data;
		expect(tombstone.hike).toBeNull();
		expect(tombstone.version.places).toBeUndefined();
		expect(merge(ridge, tombstone, spring, ridge)).toStrictEqual(retained);
		expect(retained.hike).toStrictEqual(ridge.hike);
		expect(retained.version.places).toStrictEqual(spring.version.places);
	});
	it('reproduces Android’s place loss when a tombstone is merged before the rename', () => {
		const { spring, ridge, name, tombstone, compacted, direct, staged } = data;
		expect(merge(name, tombstone)).toStrictEqual(compacted);
		expect(merge(ridge, name, tombstone, ridge)).toStrictEqual(direct);
		expect(merge(ridge, compacted, ridge)).toStrictEqual(staged);
		expect(direct.version.clock).toStrictEqual(staged.version.clock);
		expect(direct.hike?.places).toStrictEqual(spring.hike?.places);
		expect(direct.version.places).toStrictEqual(spring.version.places);
		expect(staged.hike).not.toBeNull();
		expect(staged.hike?.places).toBeUndefined();
		expect(staged.version.places).toBeUndefined();
	});
	it('loses the spring even when both equal-clock results reach the next reader', () => {
		const { spring, direct, staged } = data;
		expect(merge(spring, direct, staged, direct)).toStrictEqual(staged);
		expect(merge(staged, direct, staged, spring)).toStrictEqual(staged);
	});
	it('requires a checkpoint for deletion and treats any new live edit as a restore', () => {
		expect(() => merge()).toThrow('No evidence');
		expect(() => changed(null, null, 'web')).toThrow('checkpoint');
		const unchanged = changed(data.initial, data.initial.hike, 'web');
		expect(merge(unchanged, data.delete)).toStrictEqual(data.delete);
		const restored = changed(data.delete, data.initial.hike, 'web');
		expect(restored.version.clock).toEqual({ phone: 1, laptop: 1, web: 1 });
		expect(merge(data.initial, data.delete, restored)).toStrictEqual(restored);
	});
});
