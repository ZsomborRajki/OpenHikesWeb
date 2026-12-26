import type { Version } from '../hike-library.ts';
import type { FileSaver } from '#lib/general/file-saver.ts';
import type { BackupResult, TransferInput } from './backup.ts';

export class Backups {
	#busy = $state(false);
	#result = $state.raw<
		| Exclude<BackupResult, { status: 'download' }>
		| { status: 'requested'; count: number; remaining?: Version[]; part?: number }
		| null
	>(null);
	constructor(
		private readonly run: (file: TransferInput) => Promise<BackupResult>,
		private readonly files: FileSaver
	) {}
	get busy() {
		return this.#busy;
	}
	get result() {
		return this.#result;
	}
	async next() {
		const result = this.result;
		if (result?.status === 'requested' && result.remaining)
			await this.start(result.remaining, (result.part ?? 1) + 1);
	}
	async start(file: TransferInput, part = 1) {
		if (this.busy) return;
		this.#busy = true;
		this.#result = null;
		try {
			const result = await this.run(file);
			if (result.status === 'download') {
				this.files.save({
					contents: result.contents,
					mimeType: 'application/zip',
					name:
						part === 1 && !result.remaining
							? 'OpenHikes Backup.zip'
							: 'OpenHikes Backup ' + String(part) + '.zip'
				});
				this.#result = {
					status: 'requested',
					count: result.count,
					...(result.remaining ? { remaining: result.remaining, part } : {})
				};
			} else this.#result = result;
		} catch {
			this.#result = { status: 'failed', problem: 'unavailable' };
		} finally {
			this.#busy = false;
		}
	}
}
