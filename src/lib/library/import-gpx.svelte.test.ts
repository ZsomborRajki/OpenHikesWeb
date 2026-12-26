import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { vi, describe, expect, it } from 'vitest';
import { ImportGpx } from './import-gpx.svelte.ts';
describe('Bulk import', () => {
	it('runs one file at a time and counts committed tracks on stop', async () => {
		const pending = Promise.withResolvers<{ added: number; refused: [] }>();
		const worker = { read: vi.fn(() => pending.promise), close: vi.fn() };
		const model = new ImportGpx({ drop: vi.fn(), open: () => worker });
		const files = [new File([], 'one'), new File([], 'two')];
		const running = model.start(files, en);
		expect(model.busy).toBe(true);
		expect(model.total).toBe(2);
		await model.start(files, en);
		model.stop();
		expect(model.stopping).toBe(true);
		pending.resolve({ added: 1, refused: [] });
		await running;
		expect(worker.read).toHaveBeenCalledOnce();
		expect(worker.close).toHaveBeenCalledOnce();
		expect(model.added).toBe(1);
		expect(model.done).toBe(0);
		expect(model.stopped).toBe(true);
		expect(model.busy).toBe(false);
	});
	it('reports failed reads and folder problems while continuing with the rest', async () => {
		const drop = vi
			.fn()
			.mockResolvedValueOnce({
				files: [new File([], 'one'), new File([], 'two')],
				refused: ['locked']
			})
			.mockRejectedValueOnce(new Error('folder'));
		const worker = {
			read: vi
				.fn()
				.mockRejectedValueOnce(new Error('one'))
				.mockResolvedValueOnce({ added: 2, refused: [] }),
			close: vi.fn()
		};
		const model = new ImportGpx({ drop, open: () => worker });
		await model.start({} as DataTransfer, en);
		expect(model.refused?.map((r) => r.name)).toEqual(['locked', 'one']);
		expect(model.done).toBe(2);
		expect(model.added).toBe(2);
		await model.start({} as DataTransfer, en);
		expect(model.refused).toEqual([{ problem: 'file' }]);
	});
});
