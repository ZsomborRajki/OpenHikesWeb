import { crc32 } from 'node:zlib';
import { describe, it, expect } from 'vitest';
import { gpxDocument } from '#lib/hikes/gpx/gpx-writer.ts';
import { walk } from './library.fixtures.ts';
import { gpxArchive } from './gpx-archive.ts';
describe('GPX archive', () => {
	it('writes an indexed ZIP with distinct UTF-8 names, pauses and original times', async () => {
		const hikes = [
			{ ...walk(), title: 'Été' },
			{ ...walk('two'), title: 'Été', notes: 'Noon' }
		];
		const archive = gpxArchive(hikes, 'Meine Wanderungen');
		expect(archive.name).toBe('Meine Wanderungen.zip');
		const bytes = Buffer.from(await archive.contents.arrayBuffer());
		expect(bytes.readUInt32LE(-22 + bytes.length)).toBe(0x06054b50);
		expect(bytes.readUInt16LE(bytes.length - 12)).toBe(2);
		let index = bytes.readUInt32LE(bytes.length - 6);
		for (const [i, hike] of hikes.entries()) {
			expect(bytes.readUInt32LE(index)).toBe(0x02014b50);
			const offset = bytes.readUInt32LE(index + 42);
			expect(bytes.readUInt32LE(offset)).toBe(0x04034b50);
			const length = bytes.readUInt16LE(index + 28);
			const name = bytes.subarray(index + 46, index + 46 + length);
			expect(name.toString()).toBe(String(i + 1) + ' Été.gpx');
			expect(bytes.subarray(offset + 30, offset + 30 + length)).toEqual(name);
			const start = offset + 30 + length;
			const data = bytes.subarray(start, start + bytes.readUInt32LE(index + 20));
			expect(crc32(data)).toBe(bytes.readUInt32LE(offset + 14));
			expect(data.toString()).toBe(gpxDocument(hike));
			expect(data.toString()).toContain('<time>');
			index += 46 + length;
		}
		expect(index).toBe(bytes.length - 22);
	});
});
