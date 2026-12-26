import { describe, it, expect, vi } from 'vitest';
import { tileQueue } from './tile-queue.ts';

describe('the tile render queue', () => {
	it('drops a bitmap from a retired archive even when rendering finishes late', async () => {
		let archive = 'old';
		const close = vi.fn();
		const reply = vi.fn();
		const gate = Promise.withResolvers<number>();
		const enqueue = tileQueue(
			async ({ id }) => {
				const drawn = archive;
				if (id === 2) await gate.promise;
				return { archive: drawn, partial: false, data: { close } as unknown as ImageBitmap };
			},
			reply,
			() => archive
		);
		const tile = { zoom: 11, x: 1094, y: 715 };
		enqueue({ id: 1, tile });
		enqueue({ id: 2, tile });
		await vi.waitFor(() =>
			expect(reply).toHaveBeenCalledWith(
				1,
				expect.objectContaining({ revision: 1, archive: 'old' })
			)
		);
		archive = 'next';
		enqueue({ id: 3, tile, ground: true });
		await vi.waitFor(() =>
			expect(reply).toHaveBeenCalledWith(
				3,
				expect.objectContaining({ revision: 2, archive: 'next' })
			)
		);
		gate.resolve(0);
		await vi.waitFor(() =>
			expect(reply).toHaveBeenCalledWith(2, {
				partial: true,
				archive: 'next',
				revision: 2,
				retired: true
			})
		);
		expect(close).toHaveBeenCalledOnce();
	});
	it('runs four jobs and cancels both queued and active tiles', async () => {
		const gate = Promise.withResolvers<number>();
		const close = vi.fn();
		const reply = vi.fn();
		const render = vi.fn(async ({ id }: { id: number }) => {
			await gate.promise;
			if (id === 2) throw new Error('missing');
			return { partial: false, data: { close } as unknown as ImageBitmap };
		});
		const enqueue = tileQueue(render, reply, () => undefined);
		for (let id = 1; id <= 6; id++) enqueue({ id, tile: { zoom: 14, x: id, y: 0 } });
		enqueue({ id: 1 });
		enqueue({ id: 5 });
		expect(render).toHaveBeenCalledTimes(4);
		gate.resolve(0);
		await vi.waitFor(() => expect(reply).toHaveBeenCalledTimes(4));
		expect(close).toHaveBeenCalledOnce();
		expect(reply).toHaveBeenCalledWith(2, { partial: true });
		expect(render.mock.calls.map(([job]) => job.id)).toEqual([1, 2, 3, 4, 6]);
	});
});
