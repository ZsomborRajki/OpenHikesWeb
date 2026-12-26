import { streamXmlParser } from '#lib/hikes/adapters/stream-xml-parser.ts';
import { readGpx } from '#lib/hikes/gpx/gpx-reader.ts';
import { importFile } from '#lib/library/import-file.ts';
import { digest } from './digest.ts';
import { library } from './worker-store.ts';

const controller = new AbortController();
self.onmessage = ({ data }: MessageEvent<{ file: File; tint: string } | null>) => {
	if (!data) {
		controller.abort();
		return;
	}
	const now = new Date();
	const parse = (text: string) =>
		readGpx(text, streamXmlParser, {
			now: now.getTime(),
			offsetMinutesAt: (instant) => -new Date(instant).getTimezoneOffset()
		});
	void importFile(
		data.file,
		{ library, digest, now, parse, tint: data.tint },
		controller.signal
	).then((result) => self.postMessage(result));
};
