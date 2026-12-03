//
// Raw DEFLATE unpacked by the browser's `DecompressionStream`, which every
// browser the site supports has (Safari since 16.4), and Node too, so the
// suites run this very code.
//
// The stream is read no further than the length the envelope gave, and one
// byte past it is enough to refuse it: a square that lies about its length
// cannot make the page unpack a gigabyte to find out. A stream cut short, or
// one with bytes after its end, errors in the browser's decoder.
//

import type { Inflate } from '../packed-bytes.ts';

export const inflateRaw: Inflate = async (payload, length) => {
	// A copy, so its buffer is an ArrayBuffer, which a Blob takes, and never shared memory.
	const packed = new Blob([payload.slice()]);
	const reader = packed.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
	const body = new Uint8Array(length);
	let filled = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (filled + value.length > length) {
			await reader.cancel();
			throw new RangeError('The stream unpacks to more than its envelope says.');
		}
		body.set(value, filled);
		filled += value.length;
	}
	if (filled !== length) throw new RangeError('The stream unpacks to less than its envelope says.');
	return body;
};
