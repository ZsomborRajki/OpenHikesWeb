import { vi, describe, it, expect } from 'vitest';
import { Backups } from './backups.svelte.ts';
import type { BackupResult } from './backup.ts';
describe('Backup feedback', () => {
	it('requests a single download and reports failure to start or save', async () => {
		const file = new Blob();
		const pending = Promise.withResolvers<BackupResult>();
		const download = { status: 'download', contents: file, count: 5 } as const;
		const run = vi
			.fn()
			.mockReturnValueOnce(pending.promise)
			.mockResolvedValueOnce({ status: 'failed', problem: 'blocked' })
			.mockResolvedValueOnce(download);
		const save = vi.fn();
		const model = new Backups(run, { save });
		const start = model.start(null);
		expect(model.busy).toBe(true);
		await model.start(file);
		expect(run).toHaveBeenCalledOnce();
		pending.resolve(download);
		await start;
		expect(save).toHaveBeenCalledWith({
			name: 'OpenHikes Backup.zip',
			mimeType: 'application/zip',
			contents: file
		});
		expect(model.result).toEqual({ status: 'requested', count: 5 });
		await model.start(file);
		expect(model.result).toEqual({ status: 'failed', problem: 'blocked' });
		save.mockImplementationOnce(() => {
			throw new Error('blocked');
		});
		await model.start(null);
		expect(model.result).toEqual({ status: 'failed', problem: 'unavailable' });
	});
	it('requests each numbered part only when the hiker chooses it', async () => {
		const remaining = [{ id: 'next', revision: 'current' }];
		const part = { status: 'download', contents: new Blob(), count: 1 };
		const run = vi
			.fn()
			.mockResolvedValueOnce({ ...part, remaining })
			.mockResolvedValueOnce(part);
		const save = vi.fn();
		const model = new Backups(run, { save });
		await model.start(null);
		expect(save).toHaveBeenCalledOnce();
		expect(model.result).toMatchObject({ remaining });
		await model.next();
		expect(run).toHaveBeenLastCalledWith(remaining);
		expect(save).toHaveBeenLastCalledWith(
			expect.objectContaining({ name: 'OpenHikes Backup 2.zip' })
		);
		await model.next();
		expect(save).toHaveBeenCalledTimes(2);
	});
});
