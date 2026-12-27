import { describe, it, expect } from 'vitest';
import { InMemoryHikeLibrary } from './adapters/in-memory-hike-library.ts';
import { PersonalHike } from './personal-hike.svelte.ts';
import { editedHike, revertedHike } from './route-change.ts';
import { walk, value } from './library.fixtures.ts';

describe('Personal hike', () => {
	it('retains the first line including provenance, times and figures across edits and metadata changes', async () => {
		const library = new InMemoryHikeLibrary();
		const hike = walk();
		const { address } = value(await library.save(hike, null));
		const model = new PersonalHike(library, address);
		expect(model.version).toBeNull();
		const open = model.open();
		await model.open();
		await open;
		const first = editedHike(hike, hike.route.slice(1), hike.figures, false);
		expect(first.startsAt).toBe(hike.startsAt);
		expect(first.analysis).toBeNull();
		const save = model.save(first);
		expect(await model.save(first)).toBe(false);
		expect(await save).toBe(true);
		const second = editedHike(
			first,
			first.route.map(({ latitude, longitude }) => ({ latitude, longitude })),
			first.figures,
			false
		);
		expect(second.startsAt).toBeNull();
		expect(second.recorded).toBe(false);
		expect(await model.save({ ...second, title: 'A', notes: 'Flowers' })).toBe(true);
		const restored = revertedHike(value(await library.open(address)).hike);
		expect(restored).toEqual({ ...hike, title: 'A', notes: 'Flowers' });
		expect(await model.save(restored)).toBe(true);
		expect(model.hike).toEqual(restored);
		expect(model.version?.id).toBe(hike.id);
		expect(model.problem).toBeNull();
	});
	it('keeps a saved untimed recording after trim and treats a reversed line as a plan', async () => {
		const hike = walk();
		const untimed = {
			...hike,
			startsAt: null,
			route: hike.route.map(({ latitude, longitude }) => ({ latitude, longitude }))
		};
		const library = new InMemoryHikeLibrary();
		const { address } = value(await library.save(untimed, null));
		const model = new PersonalHike(library, address);
		await model.open();
		const trimmed = editedHike(untimed, untimed.route.slice(1), untimed.figures, true);
		expect(await model.save(trimmed)).toBe(true);
		expect(value(await library.open(address)).hike).toMatchObject({
			kind: 'walk',
			recorded: true,
			startsAt: null
		});
		const reversed = editedHike(trimmed, trimmed.route.toReversed(), trimmed.figures, false);
		expect(reversed).toMatchObject({ kind: 'trail', recorded: false });
		expect(revertedHike(reversed)).toEqual(untimed);
	});
	it('refuses to overwrite a later edit or recreate a missing hike', async () => {
		const library = new InMemoryHikeLibrary();
		const hike = walk();
		const { address, revision } = value(await library.save(hike, null));
		const model = new PersonalHike(library, address);
		await model.open();
		const changed = value(await library.save({ ...hike, title: 'Later' }, revision));
		expect(await model.save(hike)).toBe(false);
		expect(model.problem).toBe('conflict');
		value(await library.remove(hike.id, changed.revision));
		const missing = new PersonalHike(library, address);
		await missing.open();
		expect(missing.problem).toBe('missing');
		expect(await missing.save(hike)).toBe(false);
	});
});
