import { describe, it, expect } from 'vitest';
import { changed, golden as data, merge, replay } from './vectors.ts';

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
	it('requires an explicit deletion and a new edit to restore', () => {
		expect(() => merge()).toThrow('No evidence');
		expect(() => changed(null, null, 'web')).toThrow('checkpoint');
		const unchanged = changed(data.initial, data.initial.hike, 'web');
		expect(merge(unchanged, data.delete)).toStrictEqual(data.delete);
		const restored = changed(data.delete, data.initial.hike, 'web');
		expect(restored.version.clock).toEqual({ phone: 1, laptop: 1, web: 1 });
		expect(merge(data.initial, data.delete, restored)).toStrictEqual(restored);
	});
});
