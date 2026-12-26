import type { Catalog } from '#lib/general/catalog.ts';
import type { BackupResult, TransferInput } from '#lib/library/backup/backup.ts';
import type { Imported } from '#lib/library/import-file.ts';
import { persist, savedTint } from './save-local.ts';

// Parsing, inflating, validating and writing a library all happen off
// the main thread. The window receives just the result or a Blob handle.
export async function backup(
	file: TransferInput,
	passphrase: string,
	text: Catalog
): Promise<BackupResult> {
	const worker = new Worker(new URL('./backup-worker.ts', import.meta.url), { type: 'module' });
	try {
		return await new Promise<BackupResult>((resolve) => {
			worker.onerror = worker.onmessageerror = () =>
				resolve({ status: 'failed', problem: 'unavailable' });
			worker.onmessage = ({ data }: MessageEvent<BackupResult | 'persist'>) => {
				if (data === 'persist') persist();
				else resolve(data);
			};
			worker.postMessage({ file, passphrase, text });
		});
	} finally {
		worker.terminate();
	}
}

export function importWorker(signal: AbortSignal, text: Catalog) {
	const worker = new Worker(new URL('./import-worker.ts', import.meta.url), { type: 'module' });
	let interrupt: (() => void) | undefined;
	const stop = () => {
		if (interrupt) interrupt();
		else worker.postMessage(null);
	};
	signal.addEventListener('abort', stop);
	const tint = savedTint();
	// The whole batch uses the language in which it was started.
	worker.postMessage({ text });
	let failed = false;
	return {
		read(file: File) {
			return new Promise<Imported>((resolve, reject) => {
				const fail = () => {
					failed = true;
					reject(new Error('unavailable'));
				};
				if (failed) {
					fail();
					return;
				}
				interrupt = () => {
					worker.terminate();
					resolve({ added: 0, refused: [] });
				};
				worker.onerror = worker.onmessageerror = fail;
				worker.onmessage = ({ data }: MessageEvent<Imported | 'persist' | 'ready'>) => {
					if (data === 'ready') {
						interrupt = undefined;
						worker.postMessage('save');
						return;
					}
					if (data === 'persist') persist();
					else resolve(data);
				};
				worker.postMessage({ file, tint });
			});
		},
		close() {
			signal.removeEventListener('abort', stop);
			worker.terminate();
		}
	};
}
