import type { FileSaver } from '#lib/general/file-saver.ts';
import type { BackupResult } from './backup.ts';

export class Backups {
	#busy = $state(false);
	#result = $state.raw<
		Exclude<BackupResult, { status: 'download' }> | { status: 'requested'; count: number } | null
	>(null);
	constructor(
		private readonly run: (file: Blob | null) => Promise<BackupResult>,
		private readonly files: FileSaver
	) {}
	get busy() {
		return this.#busy;
	}
	get result() {
		return this.#result;
	}
	async start(file: Blob | null) {
		if (this.busy) return;
		this.#busy = true;
		this.#result = null;
		try {
			const result = await this.run(file);
			if (result.status === 'download') {
				this.files.save({
					contents: result.contents,
					mimeType: 'application/zip',
					name: 'OpenHikes Backup.zip'
				});
				this.#result = { status: 'requested', count: result.count };
			} else this.#result = result;
		} catch {
			this.#result = { status: 'failed', problem: 'unavailable' };
		} finally {
			this.#busy = false;
		}
	}
}
