import { describe, expect, it } from 'vitest';
import { LATITUDE_LIMIT } from '#lib/general/geodesy.ts';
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
	it('restores a drawn bend on removing an inserted stop, even after reload', () => {
		const { maker } = subject();
		maker.setFollowsPaths(false);
		const bend = ridge(47.722, 10);
		maker.draw(finger, 40);
		const original = maker.fragment;
		maker.addStop(bend, 0);
		expect(maker.draft.stops).toHaveLength(3);
		const split = maker.fragment;
		maker.removeStop(1);
		expect(maker.fragment).toBe(original);
		maker.openLink(split);
		maker.removeStop(1);
		expect(maker.fragment).toBe(original);
	});
	it('keeps the original bend when the extra stop was off the line', () => {
		const { maker } = subject();
		maker.setFollowsPaths(false);
		maker.draw(finger, 40);
		maker.addStop(ridge(47.724, 90), 0);
		maker.removeStop(1);
		expect(maker.routeCoordinates).toEqual(finger);
	});
	it('restores a curved way back when the same loop is closed again', () => {
		const { maker } = subject();
		maker.setFollowsPaths(false);
		maker.addStop(a);
		maker.addStop(ridge(47.722, 300));
		maker.addStop(c);
		maker.draw([c, ridge(47.722, -18), a], 40);
		expect(maker.draft.returnsToStart).toBe(true);
		const original = maker.fragment;
		maker.setReturnsToStart(false);
		expect(maker.draft.legs).toHaveLength(2);
		maker.setReturnsToStart(true);
		expect(maker.fragment).toBe(original);
		maker.setReturnsToStart(false);
		maker.moveStop(2, b);
		maker.setReturnsToStart(true);
		expect(maker.draft.legs.at(-1)?.drawing).toBeUndefined();
	});
	it('keeps both drawn sides when removing the first stop rotates a loop', () => {
		const { maker } = subject();
		maker.setFollowsPaths(false);
		const left = ridge(47.722, -250);
		const right = ridge(47.722, 250);
		maker.draw([a, left, c, right, a], 40);
		expect(maker.draft.stops).toHaveLength(4);
		expect(maker.draft.returnsToStart).toBe(true);
		maker.removeStop(0);
		expect(maker.draft.returnsToStart).toBe(true);
		expect(maker.routeCoordinates).toEqual([left, c, right, a, left]);
		const link = maker.fragment;
		expect(maker.openLink(link)).toEqual({ ok: true });
		expect(maker.draft.legs.at(-1)?.coordinates).toHaveLength(3);
	});
	it('keeps endpoint identities when a provisional bend disappears', async () => {
		const { maker, settle } = subject();
		maker.draw([a, ridge(47.722, 90), c], 40);
		expect(maker.draft.stops.map((p) => p.id)).toEqual(['1', '2', '3']);
		await settle(0, [ridge(47.718, 5), b, ridge(47.726, 5)]);
		expect(maker.draft.stops.map((p) => p.id)).toEqual(['1', '3']);
	});
	it('accepts a held line after an earlier stop moves without undoing that move', async () => {
		const { maker, asks, settle } = subject();
		maker.addStop(ridge(47.71));
		maker.addStop(a);
		maker.draw(finger, 40);
		const moved = ridge(47.714);
		maker.moveStop(0, moved);
		expect(asks[0]?.signal.aborted).toBe(false);
		await settle(0);
		expect(maker.draft.stops[0]).toMatchObject(moved);
		expect(maker.draft.legs.at(-1)?.drawing).toBe('path');
		expect(maker.routeCoordinates).toMatchObject([moved, a, b, c]);
	});
	it('keeps matching a later intact line when an earlier line changes', async () => {
		const { maker, asks, settle } = subject();
		const d = ridge(47.73);
		maker.draw(finger, 40);
		maker.draw([c, d], 40);
		maker.moveStop(0, b);
		expect(asks[0]?.signal.aborted).toBe(true);
		await settle(0);
		await settle(1, [c, d]);
		expect(maker.draft.stops[0]).toMatchObject(b);
		expect(maker.draft.legs.at(-1)?.drawing).toBe('path');
	});
	it('rejects new strokes off the slippy map while keeping old links readable', () => {
		const { maker, asks } = subject();
		const pole = ridge(86);
		maker.draw([a, pole], 40);
		expect(maker.tracing.problem).toBe('outside');
		expect(maker.fragment).toBe('');
		expect(asks).toHaveLength(0);
		const old = draftFragment({ ...EMPTY_DRAFT, stops: [pole] });
		expect(maker.openLink(old)).toEqual({ ok: true });
		expect(maker.fragment).toBe(old);
	});
	it.each([1, -1])('keeps both link and GPX rounding inside the map at sign %i', async (sign) => {
		const { maker, settle } = subject();
		const edge = ridge(sign * LATITUDE_LIMIT);
		const near = ridge(sign * 85.05);
		const safe = ridge(sign * 85.051128);
		maker.draw([near, edge], 20);
		expect(maker.tracing.problem).toBe('outside');
		expect(maker.fragment).toBe('');
		maker.draw([near, safe], 20);
		const original = maker.fragment;
		expect(original).not.toBe('');
		await settle(0, [near, edge, safe]);
		expect(maker.fragment).toBe(original);
		expect(maker.tracing.problem).toBe('outside');
		expect(maker.openLink(original)).toEqual({ ok: true });
		expect(maker.routeCoordinates.at(-1)?.latitude).toBe(safe.latitude);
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
