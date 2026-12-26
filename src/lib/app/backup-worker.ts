import { library } from './worker-store.ts';
import { transfer, type TransferInput } from '#lib/library/backup/backup.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
self.onmessage = ({ data }: MessageEvent<TransferInput>) => {
	void transfer(library, data, inflateRaw, () => crypto.randomUUID()).then((result) =>
		self.postMessage(result)
	);
};
