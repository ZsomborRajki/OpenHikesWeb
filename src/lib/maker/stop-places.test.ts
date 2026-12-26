import { describe, it, expect } from 'vitest';
import { KINDS, type Place } from '#lib/places/place-square.ts';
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
const place: Place = {
	...point,
	id: '0/1',
	name: 'Hut',
	tags: new Map(),
	kind: KINDS[5],
	box: {
		north: point.latitude,
		south: point.latitude,
		east: point.longitude,
		west: point.longitude
	}
};
const link = draftFragment({
	stops: [point],
	startIsOpen: false,
	followsPaths: false,
	returnsToStart: false
});
function open() {
	const answer = Promise.withResolvers<readonly Place[]>();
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
	it('keeps a late place name for Undo without attaching it to a moved stop', async () => {
		const { maker, answer } = open();
		maker.moveStop(0, spot(3));
		answer.resolve([place]);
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
		expect(maker.draft.stops[0]?.name).toBe('Path');
		const second = open();
		second.maker.close();
		second.answer.resolve([place]);
		await second.answer.promise;
		expect(second.maker.waypoints).toHaveLength(0);
	});
});
