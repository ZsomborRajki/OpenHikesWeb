import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { inflateRaw } from './deflate-raw.ts';

const BODY = Uint8Array.from({ length: 300_000 }, (_, index) => (index * 31) % 251);
const PACKED = new Uint8Array(deflateRawSync(BODY));

describe('inflateRaw', () => {
	it('unpacks raw DEFLATE to the length it was said to hold', async () => {
		expect(await inflateRaw(PACKED, BODY.length)).toEqual(BODY);
	});

	it('unpacks a stream that is part of a larger buffer', async () => {
		const file = Uint8Array.from([9, 9, ...PACKED]);

		expect(await inflateRaw(file.subarray(2), BODY.length)).toEqual(BODY);
	});

	it('stops at the length it was said to hold, and refuses the stream', async () => {
		await expect(inflateRaw(PACKED, 1000)).rejects.toThrow(RangeError);
	});

	it('refuses a stream that ends before the length it was said to hold', async () => {
		await expect(inflateRaw(PACKED, BODY.length + 1)).rejects.toThrow(RangeError);
	});

	it('refuses a stream that is not DEFLATE', async () => {
		await expect(inflateRaw(Uint8Array.of(0xff, 0xff, 0xff), 10)).rejects.toThrow();
	});
});
