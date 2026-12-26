import type { FileSaver } from '#lib/general/file-saver.ts';
import type { BackupResult, TransferInput } from './backup.ts';

type Requested = Omit<Extract<BackupResult, { status: 'download' }>, 'contents' | 'status'> & {
	status: 'requested';
	failure?: Extract<BackupResult, { status: 'failed' }>['problem'];
};
export class Backups {
	#busy = $state(false);
	#result = $state.raw<Exclude<BackupResult, { status: 'download' }> | Requested | null>(null);
	constructor(
		private readonly run: (file: TransferInput, passphrase: string) => Promise<BackupResult>,
		private readonly files: FileSaver
	) {}
	get busy() {
		return this.#busy;
	}
	get result() {
		return this.#result;
	}
	async next(passphrase = '') {
		const result = this.result;
		if (
			result?.status === 'requested' &&
			result.remaining &&
			result.part &&
			result.failure !== 'conflict'
		)
			await this.#attempt(
				{ previous: result.part, remaining: result.remaining },
				passphrase,
				result
			);
	}
	async start(file: TransferInput, passphrase = '') {
		await this.#attempt(file, passphrase);
	}
	async #attempt(file: TransferInput, passphrase: string, last?: Requested) {
		if (this.busy) return;
		this.#busy = true;
		if (!last) this.#result = null;
		try {
			const result = await this.run(file, passphrase);
			if (result.status === 'download') {
				this.files.save({
					contents: result.contents,
					mimeType: 'application/zip',
					name: !result.part
						? 'OpenHikes Backup.zip'
						: 'OpenHikes Backup ' + result.part.set + ' Part ' + String(result.part.number) + '.zip'
				});
				this.#result = {
					status: 'requested',
					count: result.count,
					...(result.part ? { part: result.part } : {}),
					...(result.remaining ? { remaining: result.remaining } : {})
				};
			} else if (last && result.status === 'failed')
				this.#result = { ...last, failure: result.problem };
			else this.#result = result;
		} catch {
			this.#result = last
				? { ...last, failure: 'unavailable' }
				: { status: 'failed', problem: 'unavailable' };
		} finally {
			this.#busy = false;
		}
	}
}
