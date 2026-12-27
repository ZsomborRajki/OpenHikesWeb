import de from '#lib/general/catalogs/de.json' with { type: 'json' };
import { Measurements } from '#lib/general/formatting.ts';
import { stopHeading } from './stop-line.ts';
import { describe, it, expect } from 'vitest';
import type { Recovered } from './stop-places.ts';
import { TrailMaker } from './trail-maker.svelte.ts';
import {
	ManualSchedule,
	ScriptedHeights,
	ScriptedRouter,
	spot,
	nameKey
} from './trail-maker.fixtures.ts';
import { draftFragment } from './draft-link.ts';

const point = spot(0);
const recovered = { places: [{ ...point, name: 'Hut', symbol: 'shelter' }], partial: false };
const link = draftFragment({
	stops: [point],
	startIsOpen: false,
	followsPaths: false,
	returnsToStart: false
});
function open() {
	const answer = Promise.withResolvers<Recovered>();
	const router = new ScriptedRouter();
	router.names.set(nameKey(point), 'Path');
	const maker = new TrailMaker({
		router,
		heights: new ScriptedHeights().read,
		schedule: new ManualSchedule().schedule,
		newId: () => 'first',
		now: () => new Date(0),
		readStops: () => answer.promise
	});
	maker.openLink(link);
	return { maker, answer };
}
describe('stop names in a drawing opened from a link', () => {
	it('translates a recovered unnamed spring only for display', async () => {
		const { maker, answer } = open();
		answer.resolve({
			places: [{ ...point, name: 'Spring', fallback: 'spring', symbol: 'water' }],
			partial: false
		});
		await answer.promise;
		const stop = maker.draft.stops[0];
		if (!stop) throw new Error('Missing stop');
		expect(
			stopHeading(de, stop, { kind: 'start' }, new Measurements('de', 'metric', 'celsius'))
		).toBe('Quelle');
		expect(maker.waypoints).toMatchObject([{ name: 'Spring', kind: 'water' }]);
		expect(maker.fragment).toBe(link);
	});
	it('keeps a late place name for Undo without attaching it to a moved stop', async () => {
		const { maker, answer } = open();
		expect(maker.recovery).toBe('pending');
		maker.moveStop(0, spot(3));
		expect(maker.recovery).toBe('ready');
		answer.resolve(recovered);
		await answer.promise;
		expect(maker.waypoints).toHaveLength(0);
		maker.undo();
		expect(maker.draft.stops[0]?.name).toBe('Hut');
		expect(maker.waypoints).toMatchObject([{ name: 'Hut', kind: 'shelter' }]);
		expect(maker.fragment).toBe(link);
		expect(maker.canUndo).toBe(false);
		maker.redo();
		expect(maker.waypoints).toHaveLength(0);
	});
	it('keeps the path name if a square fails and ignores answers after leaving', async () => {
		const { maker, answer } = open();
		answer.reject(new Error('unavailable'));
		await expect(answer.promise).rejects.toThrow();
		expect(maker.recovery).toBe('partial');
		expect(maker.draft.stops[0]?.name).toBe('Path');
		const second = open();
		second.maker.close();
		second.answer.resolve(recovered);
		await second.answer.promise;
		expect(second.maker.waypoints).toHaveLength(0);
	});
});
