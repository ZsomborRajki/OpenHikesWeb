import { library } from './worker-store.ts';
import { transfer } from '#lib/library/backup/backup.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
self.onmessage = ({ data }: MessageEvent<Blob | null>) => {
	void transfer(library, data, inflateRaw, () => crypto.randomUUID()).then((result) =>
		self.postMessage(result)
	);
};
