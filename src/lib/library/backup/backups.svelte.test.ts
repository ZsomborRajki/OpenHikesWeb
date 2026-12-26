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
});
