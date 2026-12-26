import { fill, type Catalog } from '#lib/general/catalog.ts';
import type { FileSaver } from '#lib/general/file-saver.ts';
import type { BackupResult, TransferInput } from './backup.ts';

interface Words {
	text: Catalog;
	locale: string;
}
type Requested = Omit<Extract<BackupResult, { status: 'download' }>, 'contents' | 'status'> & {
	status: 'requested';
	failure?: Extract<BackupResult, { status: 'failed' }>['problem'];
};
export class Backups {
	#busy = $state(false);
	#result = $state.raw<Exclude<BackupResult, { status: 'download' }> | Requested | null>(null);
	constructor(
		private readonly run: (
			file: TransferInput,
			passphrase: string,
			text: Catalog
		) => Promise<BackupResult>,
		private readonly files: FileSaver
	) {}
	get busy() {
		return this.#busy;
	}
	get result() {
		return this.#result;
	}
	async next(words: Words, passphrase = '') {
		const result = this.result;
		if (
			result?.status === 'requested' &&
			result.remaining &&
			result.part &&
			result.failure !== 'conflict'
		)
			await this.#attempt(
				words,
				{ previous: result.part, remaining: result.remaining },
				passphrase,
				result
			);
	}
	async start(words: Words, file: TransferInput, passphrase = '') {
		await this.#attempt(words, file, passphrase);
	}
	async #attempt(
		{ text, locale }: Words,
		file: TransferInput,
		passphrase: string,
		last?: Requested
	) {
		if (this.busy) return;
		this.#busy = true;
		if (!last) this.#result = null;
		try {
			const result = await this.run(file, passphrase, text);
			if (result.status === 'download') {
				this.files.save({
					contents: result.contents,
					mimeType: 'application/zip',
					name: !result.part
						? text.backupName + '.zip'
						: fill(text.backupPartName, {
								set: result.part.set,
								part: result.part.number.toLocaleString(locale)
							}) + '.zip'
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
