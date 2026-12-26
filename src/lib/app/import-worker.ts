import type { Catalog } from '#lib/general/catalog.ts';
import { streamXmlParser } from '#lib/hikes/adapters/stream-xml-parser.ts';
import { readGpx } from '#lib/hikes/gpx/gpx-reader.ts';
import { importFile } from '#lib/library/import-file.ts';
import { digest } from './digest.ts';
import { library } from './worker-store.ts';

const controller = new AbortController();
// Do not enter storage until the window accepts this file. Before that
// handshake Stop can terminate even a synchronous waypoint search.
let proceed: (() => void) | undefined;
function ready() {
	return new Promise<void>((resolve) => {
		proceed = resolve;
		self.postMessage('ready');
	});
}
let text: Catalog;
self.onmessage = ({
	data
}: MessageEvent<{ text: Catalog } | { file: File; tint: string } | null | 'save'>) => {
	if (data === 'save') {
		proceed?.();
		return;
	}
	if (!data) {
		controller.abort();
		return;
	}
	if ('text' in data) {
		text = data.text;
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
		{ library, digest, now, parse, ready, text, tint: data.tint },
		controller.signal
	).then((result) => self.postMessage(result));
};
