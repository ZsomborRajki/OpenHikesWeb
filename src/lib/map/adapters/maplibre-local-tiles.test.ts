import { describe, expect, it, vi } from 'vitest';
import type { TileRequest, TileReply } from '../tile-messages.ts';
import { LocalTiles } from './maplibre-local-tiles.ts';

type Load = (
	request: { url: string },
	controller: AbortController
) => Promise<{ data: ArrayBuffer | ImageBitmap }>;
const { addProtocol, removeProtocol } = vi.hoisted(() => ({
	addProtocol: vi.fn<(protocol: string, load: Load) => void>(),
	removeProtocol: vi.fn()
}));
vi.mock('maplibre-gl', () => ({ addProtocol, removeProtocol }));

class TileWorker {
	readonly postMessage = vi.fn<(request: TileRequest) => void>();
	readonly terminate = vi.fn();
	onmessage?: (message: { data: TileReply }) => void;
	onerror?: () => void;
	reply(data: TileReply) {
		this.onmessage?.({ data });
	}
}
function attached() {
	const worker = new TileWorker();
	const start = vi.fn(() => worker as unknown as Worker);
	const local = new LocalTiles(start);
	const map = {
		once: vi.fn<(event: string, callback: () => void) => void>(),
		on: vi.fn<(event: string, callback: () => void) => void>(),
		refreshTiles: vi.fn(),
		getSource: vi.fn((id: string) => id === 'relief')
	};
	local.attach(map as unknown as Parameters<LocalTiles['attach']>[0], 'relief');
	const load = addProtocol.mock.calls.at(-1)?.[1];
	const settle = map.on.mock.calls[0]?.[1];
	if (!load || !settle) throw new Error('Unregistered tile reader');
	const ask = (host = 'light', cancel = new AbortController(), x = 40) =>
		load(
			{
				url:
					local.protocol +
					'://' +
					host.replace('?feet', '') +
					'/14/' +
					String(x) +
					'/10' +
					(host.includes('?') ? '?feet' : '')
			},
			cancel
		);
	return { local, map, ask, worker, start, settle };
}

describe('MapLibre’s local worker tiles', () => {
	it('starts only for a needed tile and transfers the requested palette and height units', async () => {
		const { local, worker, start, ask } = attached();
		expect(await ask()).toEqual({ data: new ArrayBuffer(0) });
		local.setEnabled(true);
		const stopped = new AbortController();
		stopped.abort();
		await ask('dark', stopped);
		expect(start).not.toHaveBeenCalled();

		const pending = ask('dark?feet');
		expect(worker.postMessage).toHaveBeenCalledWith({
			id: 3,
			tile: { zoom: 14, x: 40, y: 10 },
			dark: true,
			feet: true
		});
		const data = new ArrayBuffer(100);
		worker.reply({ id: 3, partial: false, data });
		expect((await pending).data).toBe(data);
		local.destroy();
		expect(worker.terminate).toHaveBeenCalledOnce();
		expect(removeProtocol).toHaveBeenCalledWith(local.protocol);
	});
	it('cancels the tile being panned past and releases pending reads on a style change', async () => {
		const { local, worker, start, ask, settle, map } = attached();
		local.setEnabled(true);
		const stop = new AbortController();
		const a = ask('light', stop);
		const b = ask('light');
		stop.abort();
		expect(worker.postMessage).toHaveBeenLastCalledWith({ id: 1 });
		const close = vi.fn();
		worker.reply({ id: 1, partial: true, data: { close } as unknown as ImageBitmap });
		expect(close).toHaveBeenCalledOnce();
		local.setEnabled(false);
		expect(start).toHaveBeenCalledTimes(1);
		expect(worker.terminate).toHaveBeenCalledOnce();
		expect(await a).toEqual({ data: new ArrayBuffer(0) });
		expect(await b).toEqual({ data: new ArrayBuffer(0) });
		settle();
		expect(map.refreshTiles).not.toHaveBeenCalled();
	});
	it('refreshes only incomplete tiles on the next settle and the full source on a new archive', async () => {
		const { local, worker, ask, settle, map } = attached();
		local.setEnabled(true);
		const first = ask();
		worker.reply({ id: 1, partial: true, archive: 'one', revision: 1 });
		await first;
		map.getSource.mockReturnValueOnce(false);
		settle();
		expect(map.refreshTiles).not.toHaveBeenCalled();
		settle();
		expect(map.refreshTiles).toHaveBeenCalledWith('relief', [{ z: 14, x: 40, y: 10 }]);
		// The camera settled at B with A cached, then went back to A.
		settle();
		expect(map.refreshTiles).toHaveBeenCalledTimes(2);
		const retry = ask();
		worker.reply({ id: 2, partial: false, archive: 'one', revision: 1 });
		await retry;
		settle();
		expect(map.refreshTiles).toHaveBeenCalledTimes(2);
		const changed = ask();
		worker.reply({ id: 3, partial: false, archive: 'two', revision: 2 });
		await changed;
		map.once.mock.calls.at(-1)?.[1]();
		expect(map.refreshTiles).toHaveBeenLastCalledWith('relief');
	});
	it('releases a failed worker and restarts it for the next tile', async () => {
		const { local, worker, start, ask } = attached();
		local.setEnabled(true);
		const first = ask();
		worker.onerror?.();
		expect(await first).toEqual({ data: new ArrayBuffer(0) });
		const second = ask();
		worker.reply({ id: 2, partial: false });
		await second;
		expect(start).toHaveBeenCalledTimes(2);
	});
	it('discards late replies from a source removed on a unit change', async () => {
		const { local, worker, ask } = attached();
		local.setEnabled(true);
		const meters = ask();
		local.setEnabled(true);
		const feet = ask('light?feet');
		expect(worker.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ feet: true }));
		worker.reply({ id: 2, partial: false, data: new ArrayBuffer(2) });
		worker.reply({ id: 1, partial: false, data: new ArrayBuffer(1) });
		expect((await meters).data).toEqual(new ArrayBuffer(0));
		expect((await feet).data).toEqual(new ArrayBuffer(2));
	});
	it('shares the worker across image and DEM requests and refreshes the correct source', async () => {
		const { local, worker, start, ask, settle, map } = attached();
		map.getSource.mockReturnValue(true);
		local.setEnabled(true);
		const shade = ask(),
			ground = ask('ground');
		expect(start).toHaveBeenCalledOnce();
		expect(worker.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ ground: true }));
		worker.reply({ id: 1, partial: false, archive: 'one', revision: 1 });
		local.setEnabled(true);
		worker.reply({ id: 2, partial: true, archive: 'one', revision: 1 });
		await Promise.all([shade, ground]);
		settle();
		expect(map.refreshTiles).toHaveBeenCalledWith('terrain-ground', [{ z: 14, x: 40, y: 10 }]);
		const next = ask('ground');
		worker.reply({ id: 3, partial: false, archive: 'two', revision: 2 });
		await next;
		map.once.mock.calls.at(-1)?.[1]();
		expect(map.refreshTiles).toHaveBeenCalledWith('terrain-ground');
		expect(map.refreshTiles).toHaveBeenCalledWith('relief');
	});
	it('discards late relief after the DEM changes archive and refreshes once at idle', async () => {
		const { local, worker, map, ask, settle } = attached();
		map.getSource.mockReturnValue(true);
		local.setEnabled(true);
		const first = ask();
		worker.reply({ id: 1, partial: false, archive: 'old', revision: 1 });
		await first;
		const held = ask(),
			next = ask('ground');
		worker.reply({ id: 3, partial: false, archive: 'new', revision: 2 });
		await next;
		const close = vi.fn();
		worker.reply({
			id: 2,
			partial: false,
			archive: 'old',
			revision: 1,
			data: { close } as unknown as ImageBitmap
		});
		expect(await held).toEqual({ data: new ArrayBuffer(0) });
		expect(close).toHaveBeenCalledOnce();
		const current = ask('ground');
		worker.reply({ id: 4, partial: true, archive: 'third', revision: 3 });
		await current;
		settle();
		expect(map.refreshTiles).not.toHaveBeenCalled();
		expect(map.once).toHaveBeenCalledExactlyOnceWith('idle', expect.any(Function));
		map.once.mock.calls[0]?.[1]();
		expect(map.refreshTiles.mock.calls).toEqual([['relief'], ['terrain-ground']]);
	});
	it('bounds the retry list on a long outage', async () => {
		const { local, worker, map, ask, settle } = attached();
		local.setEnabled(true);
		for (let x = 0; x < 129; x++) {
			const pending = ask('light', new AbortController(), x);
			worker.reply({ id: x + 1, partial: true });
			await pending;
		}
		settle();
		expect(map.refreshTiles).toHaveBeenCalledWith('relief', undefined);
	});
});
