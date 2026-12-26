import type { Catalog } from '#lib/general/catalog.ts';
import { library } from './worker-store.ts';
import { transfer, type TransferInput } from '#lib/library/backup/backup.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
self.onmessage = ({
	data
}: MessageEvent<{ file: TransferInput; passphrase: string; text: Catalog }>) => {
	void transfer(library, data.file, inflateRaw, () => crypto.randomUUID(), {
		passphrase: data.passphrase,
		text: data.text
	}).then((result) => self.postMessage(result));
};
