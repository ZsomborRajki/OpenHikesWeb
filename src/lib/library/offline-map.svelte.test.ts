import { describe, expect, it, vi } from 'vitest';
import { OfflineMapState, type Maps } from './offline-map.svelte.ts';
import { walk } from './library.fixtures.ts';

const empty = { bytes: 0, stamp: null, total: 0 };
const saved = { bytes: 4096, stamp: 'replacement', total: 8192 };
const hike = walk();
const version = { id: hike.id, revision: 'first' };
const stale = () => new Error('conflict');

function setup() {
	const status = vi.fn<Maps['status']>().mockResolvedValue(empty);
	const finished = Promise.withResolvers<undefined>();
	const change = vi.fn<Maps['change']>((_version, _stamp, _hike, signal) => {
		signal.addEventListener('abort', () => finished.reject(new Error('aborted')), { once: true });
		return finished.promise;
	});
	const model = new OfflineMapState({ status, change, watch: () => vi.fn() }, version);
	function nextCheck() {
		const started = Promise.withResolvers<undefined>();
		const answer = Promise.withResolvers<Awaited<ReturnType<Maps['status']>>>();
		status.mockImplementationOnce(() => {
			started.resolve(undefined);
			return answer.promise;
		});
		return { ...answer, started: started.promise };
	}
	return { status, change, model, finished, nextCheck };
}
function expectStale(model: OfflineMapState) {
	expect(model.info).toBeUndefined();
	expect(model.problem).toBeUndefined();
	expect(model.notice).toBe('mapConflict');
}

describe('Offline map controls', () => {
	it('disables stale controls quietly and clears failed checks after recovery', async () => {
		const { model, status, change } = setup();
		await model.change(hike);
		expect(change).not.toHaveBeenCalled();
		await model.refresh();
		status.mockRejectedValueOnce(stale());
		await model.refresh();
		expectStale(model);
		await model.change(hike);
		expect(change).not.toHaveBeenCalled();
		await model.refresh();
		expect(model.info).toEqual(empty);
		expect(model.notice).toBeUndefined();
		status.mockRejectedValueOnce(new Error('unreadable'));
		await model.refresh();
		expect(model.problem).toBe('mapCheckFailed');
		expect(model.info).toBeUndefined();
		await model.refresh();
		expect(model.problem).toBeUndefined();
		expect(model.info).toEqual(empty);
	});
	it.each(['recovered', 'unreadable', 'stale'])(
		'reports an interrupted download according to the final check (%s)',
		async (result) => {
			const { model, status, change } = setup();
			await model.refresh();
			const saving = model.change(hike);
			status.mockRejectedValueOnce(new Error('unreadable'));
			if (result === 'unreadable') status.mockRejectedValueOnce(new Error('unreadable'));
			if (result === 'stale') status.mockRejectedValueOnce(stale());
			await model.refresh();
			await saving;
			expect(change.mock.calls[0]?.[3].aborted).toBe(true);
			expect(model.running).toBe(false);
			if (result === 'stale') expectStale(model);
			else if (result === 'unreadable') {
				expect(model.problem).toBe('mapCheckFailed');
				expect(model.info).toBeUndefined();
				expect(model.notice).toBeUndefined();
			} else {
				expect(model.problem).toBeUndefined();
				expect(model.info).toEqual(empty);
				expect(model.notice).toBe('mapCanceled');
			}
		}
	);
	it('aborts a download when another tab edits the hike without interrupting the edit alert', async () => {
		const { model, status, change } = setup();
		await model.refresh();
		const saving = model.change(hike);
		const signal = change.mock.calls[0]?.[3];
		expect(signal?.aborted).toBe(false);
		status.mockRejectedValue(stale());
		await model.refresh();
		await saving;
		expect(signal?.aborted).toBe(true);
		expect(model.running).toBe(false);
		expectStale(model);
	});
	it('waits for the final check to confirm a stale hike despite an earlier watch', async () => {
		const { model, finished, nextCheck } = setup();
		await model.refresh();
		const watch = nextCheck();
		const latest = nextCheck();
		const saving = model.change(hike);
		const watching = model.refresh();
		finished.reject(stale());
		await latest.started;
		expect(model.problem).toBeUndefined();
		watch.reject(stale());
		await watching;
		expect(model.notice).toBeUndefined();
		expect(model.problem).toBeUndefined();
		latest.reject(stale());
		await saving;
		expectStale(model);
	});
	it('warns about a replaced map only after confirming the hike is current', async () => {
		const { model, finished, nextCheck } = setup();
		await model.refresh();
		const check = nextCheck();
		const saving = model.change(hike);
		finished.reject(stale());
		await check.started;
		expect(model.problem).toBeUndefined();
		check.resolve(saved);
		await saving;
		expect(model.info).toEqual(saved);
		expect(model.problem).toBe('mapConflict');
		expect(model.notice).toBeUndefined();
		expect(model.running).toBe(false);
	});
	it.each(['current', 'stale'])(
		'lets a newer watch classify a conflict when the hike is %s',
		async (result) => {
			const { model, finished, nextCheck } = setup();
			await model.refresh();
			const check = nextCheck();
			const watch = nextCheck();
			const saving = model.change(hike);
			finished.reject(stale());
			await check.started;
			const watching = model.refresh();
			check.resolve({ ...saved, stamp: 'superseded' });
			await saving;
			expect(model.problem).toBeUndefined();
			expect(model.info).toEqual(empty);
			if (result === 'current') watch.resolve(saved);
			else watch.reject(stale());
			await watching;
			if (result === 'stale') expectStale(model);
			else {
				expect(model.problem).toBe('mapConflict');
				expect(model.info).toEqual(saved);
			}
		}
	);
	it('tracks progress, prevents overlapping operations and rechecks after saving', async () => {
		const { model, status, change, finished } = setup();
		await model.refresh();
		const saving = model.change(hike);
		expect(model.running).toBe(true);
		expect(model.removing).toBe(false);
		await model.change(null);
		expect(change).toHaveBeenCalledOnce();
		change.mock.calls[0]?.[4](3, 10);
		expect(model.progress).toEqual({ done: 3, total: 10 });
		status.mockResolvedValue(saved);
		finished.resolve(undefined);
		await saving;
		expect(model.notice).toBe('mapSaved');
		expect(model.info).toEqual(saved);
	});
	it('passes the current stamp to removal and announces its completion', async () => {
		const { model, status, change, finished } = setup();
		status.mockResolvedValueOnce(saved);
		await model.refresh();
		const removing = model.change(null);
		expect(model.removing).toBe(true);
		expect(change.mock.calls[0]?.slice(0, 3)).toEqual([version, saved.stamp, null]);
		finished.resolve(undefined);
		await removing;
		expect(model.notice).toBe('mapRemoved');
		expect(model.info).toEqual(empty);
	});
	it('keeps the previous map after cancellation', async () => {
		const { model, status } = setup();
		status.mockResolvedValue(saved);
		await model.refresh();
		const saving = model.change(hike);
		model.cancel();
		await saving;
		expect(model.notice).toBe('mapCanceled');
		expect(model.info).toEqual(saved);
	});
	it('ignores late checks and cancels work when leaving the hike', async () => {
		const { model, change, nextCheck, status } = setup();
		await model.refresh();
		const saving = model.change(hike);
		const watch = nextCheck();
		const watching = model.refresh();
		model.close();
		watch.resolve(saved);
		await Promise.all([saving, watching]);
		expect(change.mock.calls[0]?.[3].aborted).toBe(true);
		expect(status).toHaveBeenCalledTimes(2);
		expect(model.info).toEqual(empty);
		expect(model.notice).toBeUndefined();
	});
	it.each([
		[Object.assign(new Error(), { name: 'QuotaExceededError' }), 'mapFull'],
		[new Error('full'), 'mapFull'],
		[new Error('size'), 'mapTooLarge'],
		[new Error('worker'), 'mapOfflineUnavailable'],
		['failure', 'mapChangeFailed']
	] as const)('reports %s after checking the remaining map', async (error, problem) => {
		const { model, finished } = setup();
		await model.refresh();
		const saving = model.change(hike);
		finished.reject(error);
		await saving;
		expect(model.problem).toBe(problem);
		expect(model.notice).toBeUndefined();
	});
});
