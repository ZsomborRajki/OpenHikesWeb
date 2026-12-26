import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { vi, describe, it, expect } from 'vitest';
import { Backups } from './backups.svelte.ts';
import type { BackupResult } from './backup.ts';
const words = { text: en, locale: 'en' };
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
		const start = model.start(words, null);
		expect(model.busy).toBe(true);
		await model.start(words, file);
		expect(run).toHaveBeenCalledOnce();
		pending.resolve(download);
		await start;
		expect(save).toHaveBeenCalledWith({
			name: 'OpenHikes Backup.zip',
			mimeType: 'application/zip',
			contents: file
		});
		expect(model.result).toEqual({ status: 'requested', count: 5 });
		await model.start(words, file);
		expect(model.result).toEqual({ status: 'failed', problem: 'blocked' });
		save.mockImplementationOnce(() => {
			throw new Error('blocked');
		});
		await model.start(words, null);
		expect(model.result).toEqual({ status: 'failed', problem: 'unavailable' });
	});
	it('uses the language at download time for the ZIP name and keeps the set ID intact', async () => {
		const part = { set: crypto.randomUUID(), number: 2, first: 2, total: 2 };
		const run = vi
			.fn()
			.mockResolvedValue({ status: 'download', contents: new Blob(), count: 1, part });
		const save = vi.fn();
		const model = new Backups(run, { save });
		await model.start(
			{ locale: 'de', text: { ...en, backupPartName: 'Teil {part} – {set}' } },
			null
		);
		expect(save).toHaveBeenCalledWith(
			expect.objectContaining({ name: 'Teil 2 – ' + part.set + '.zip' })
		);
	});
	it('requests each numbered part only when the hiker chooses it', async () => {
		const remaining = [{ id: 'next', revision: 'current' }];
		const previous = { set: crypto.randomUUID(), number: 1, first: 1, total: 2 };
		const part = { status: 'download', contents: new Blob(), count: 1, part: previous };
		const run = vi
			.fn()
			.mockResolvedValueOnce({ ...part, remaining })
			.mockResolvedValueOnce({ status: 'failed', problem: 'unavailable' })
			.mockRejectedValueOnce(new Error('worker'))
			.mockResolvedValueOnce({ ...part, part: { ...previous, number: 2, first: 2 } });
		const save = vi.fn();
		const model = new Backups(run, { save });
		await model.start(words, null);
		expect(save).toHaveBeenCalledOnce();
		expect(model.result).toMatchObject({ remaining });
		await model.next(words);
		expect(model.result).toMatchObject({ failure: 'unavailable', remaining, part: previous });
		await model.next(words);
		expect(model.result).toMatchObject({ failure: 'unavailable', remaining, part: previous });
		await model.next(words);
		expect(run).toHaveBeenLastCalledWith({ previous, remaining }, '', en);
		expect(save).toHaveBeenLastCalledWith(
			expect.objectContaining({ name: 'OpenHikes Backup ' + previous.set + ' Part 2.zip' })
		);
		await model.next(words);
		expect(save).toHaveBeenCalledTimes(2);
		run
			.mockResolvedValueOnce({ ...part, remaining })
			.mockResolvedValueOnce({ status: 'failed', problem: 'conflict' });
		await model.start(words, null);
		await model.next(words);
		expect(model.result).toMatchObject({ failure: 'conflict', remaining, part: previous });
		run.mockClear();
		await model.next(words);
		expect(run).not.toHaveBeenCalled();
	});
});
