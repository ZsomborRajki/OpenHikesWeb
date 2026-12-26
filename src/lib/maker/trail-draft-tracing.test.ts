import { describe, expect, it } from 'vitest';
import { ridge } from '#lib/routing/trail-stroke.fixtures.ts';
import { TrailMaker } from './trail-maker.svelte.ts';
import { ManualSchedule, ScriptedHeights, ScriptedRouter } from './trail-maker.fixtures.ts';
import type { Trace } from './trail-stroke-tracer.ts';
import { MAX_INTERIOR } from './drawing-link.ts';
import { draftFragment } from './draft-link.ts';
import { EMPTY_DRAFT } from './trail-draft.ts';

function subject() {
	const router = new ScriptedRouter();
	const asks: { signal: AbortSignal; answer: PromiseWithResolvers<Trace> }[] = [];
	let id = 0;
	const maker = new TrailMaker({
		router,
		heights: new ScriptedHeights().read,
		schedule: new ManualSchedule().schedule,
		now: () => new Date(0),
		newId: () => String(++id),
		trace: (_, signal) => {
			const answer = Promise.withResolvers<Trace>();
			asks.push({ answer, signal });
			return answer.promise;
		}
	});
	async function settle(i: number, points = [a, b, c]) {
		const entry = asks[i];
		if (!entry) throw new Error('No trace asked');
		entry.answer.resolve({
			pieces: [{ matched: true, coordinates: points }],
			passed: [],
			incomplete: false
		});
		await entry.answer.promise;
	}
	return { maker, router, asks, settle };
}
const a = ridge(47.718),
	b = ridge(47.722),
	c = ridge(47.726);
const finger = [a, ridge(47.722, 10), c];

describe('holding a line until its paths arrive', () => {
	it('keeps the original and the matched bends in the link and in GPX', async () => {
		const { maker, router, settle } = subject();
		maker.draw(finger, 40);
		const held = maker.fragment;
		expect(maker.routeCoordinates).toEqual(finger);
		await settle(0);
		expect(maker.routeCoordinates).toEqual([a, b, c]);
		expect(maker.fragment).not.toBe(held);
		const done = maker.fragment;
		maker.undo();
		expect(maker.fragment).toBe('');
		maker.redo();
		expect(maker.fragment).toBe(done);
		maker.openLink(done);
		expect(maker.routeCoordinates).toEqual([a, b, c]);
		const file = maker.download('Ridge');
		expect(file.ok && file.file.contents).toContain('lat="47.7220000"');
		maker.openLink(held);
		expect(maker.draft.legs[0]?.drawing).toBe('loose');
		expect(maker.fragment).toBe(held);
		expect(router.asked).toHaveLength(0);
	});
	it('settles strokes in order and reuses the first answer after Undo', async () => {
		const { maker, asks, settle } = subject();
		const d = ridge(47.73);
		maker.draw(finger, 40);
		maker.draw([c, d], 40);
		expect(asks).toHaveLength(1);
		await settle(0);
		expect(asks).toHaveLength(2);
		expect(maker.routeCoordinates).toEqual([a, b, c, d]);
		await settle(1, [c, d]);
		const both = maker.fragment;
		maker.undo();
		await Promise.resolve();
		expect(maker.routeCoordinates).toEqual([a, b, c]);
		maker.redo();
		expect(maker.fragment).toBe(both);
		expect(asks).toHaveLength(2);
	});
	it('discards late answers when the line was edited, then resumes on Undo', async () => {
		const { maker, asks, settle } = subject();
		maker.draw(finger, 40);
		maker.moveStop(0, b);
		expect(asks[0]?.signal.aborted).toBe(true);
		const edited = maker.fragment;
		await settle(0);
		expect(maker.fragment).toBe(edited);
		maker.undo();
		await settle(1);
		expect(maker.routeCoordinates).toEqual([a, b, c]);
		maker.redo();
		expect(maker.fragment).toBe(edited);
	});
	it('does not lose an unrelated routing answer while matching or editing', async () => {
		const { maker, router, settle } = subject();
		maker.addStop(ridge(47.712));
		maker.addStop(a);
		maker.draw(finger, 40);
		await router.answerAll();
		await settle(0);
		expect(maker.draft.legs.map((l) => l.snap.status)).toEqual(['snapped', 'snapped']);
		maker.addStop(ridge(47.73));
		maker.setFollowsPaths(false);
		expect(maker.draft.legs[1]?.coordinates).toMatchObject([a, b, c]);
		const fragment = maker.fragment;
		maker.openLink(fragment);
		expect(maker.draft.legs.map((l) => l.drawing)).toEqual([undefined, 'path', undefined]);
	});
	it('splits a drawn leg without losing the chosen bends or giving it to the router', async () => {
		const { maker, router, settle } = subject();
		maker.draw(finger, 40);
		await settle(0);
		const inserted = ridge(47.723);
		maker.addStop(inserted, 0);
		expect(maker.routeCoordinates).toEqual([a, b, inserted, c]);
		maker.openLink(maker.fragment);
		expect(maker.routeCoordinates).toEqual([a, b, inserted, c]);
		expect(router.asked).toHaveLength(0);
	});
	it('keeps a line when tracing is off or too wide and ignores slips', () => {
		const { maker, asks } = subject();
		maker.draw([a, b], 401);
		maker.setFollowsPaths(false);
		maker.draw([b, c], 40);
		expect(asks).toHaveLength(0);
		const before = maker.fragment;
		maker.draw([a], 40);
		expect(maker.tracing.problem).toBe('short');
		expect(maker.fragment).toBe(before);
		maker.draw([a, { latitude: 95, longitude: 10 }], 25);
		expect(maker.fragment).toBe(before);
	});
	it('refuses oversized strokes and keeps the original if a result cannot fit', async () => {
		const { maker, settle } = subject();
		const points = Array.from({ length: MAX_INTERIOR + 3 }, (_, i) => ridge(47.718 + i / 1000000));
		maker.draw(points, 40);
		expect(maker.fragment).toBe('');
		maker.draw(finger, 40);
		const before = maker.fragment;
		await settle(0, points);
		expect(maker.tracing.problem).toBe('limit');
		expect(maker.fragment).toBe(before);
		const full = draftFragment({
			...EMPTY_DRAFT,
			stops: Array.from({ length: 500 }, () => a),
			followsPaths: false
		});
		maker.openLink(full);
		maker.draw(finger, 40);
		expect(maker.fragment).toBe(full);
		expect(maker.tracing.problem).toBe('limit');
	});
});
