import { gpxFile } from '#lib/hikes/gpx/gpx-writer.ts';
import type { LibraryHike } from './hike-library.ts';

// Stored ZIP entries keep export offline and avoid prompting for multiple
// downloads. The prefix also distinguishes equal names on case-insensitive disks.
const table = Uint32Array.from({ length: 256 }, (_, value) => {
	for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
	return value;
});
function checksum(bytes: Uint8Array) {
	let crc = 0xffffffff;
	for (const byte of bytes) crc = (crc >>> 8) ^ (table[(crc ^ byte) & 255] ?? 0);
	return crc ^ 0xffffffff;
}

function headers(name: Uint8Array, data: Uint8Array, offset: number) {
	const local = new DataView(new ArrayBuffer(30));
	local.setUint32(0, 0x04034b50, true);
	local.setUint16(4, 20, true);
	local.setUint16(6, 0x800, true); // UTF-8
	local.setUint16(12, 33, true); // DOS epoch
	local.setUint32(14, checksum(data), true);
	local.setUint32(18, data.length, true);
	local.setUint32(22, data.length, true);
	local.setUint16(26, name.length, true);
	const directory = new DataView(new ArrayBuffer(46));
	directory.setUint32(0, 0x02014b50, true);
	directory.setUint16(4, 20, true);
	new Uint8Array(directory.buffer).set(new Uint8Array(local.buffer, 4), 6);
	directory.setUint32(42, offset, true);
	return { local, directory };
}

export function gpxArchive(hikes: readonly LibraryHike[], archiveName = 'My Hikes') {
	const encoder = new TextEncoder();
	const parts: BlobPart[] = [];
	const index: BlobPart[] = [];
	let offset = 0;
	let size = 0;
	for (const [i, hike] of hikes.entries()) {
		const file = gpxFile(hike);
		const name = encoder.encode(
			String(i + 1) + ' ' + Array.from(file.name.slice(0, -4)).slice(0, 58).join('') + '.gpx'
		);
		const data = encoder.encode(file.contents);
		const { local, directory } = headers(name, data, offset);
		parts.push(local, name, data);
		index.push(directory, name);
		offset += local.byteLength + name.length + data.length;
		size += directory.byteLength + name.length;
	}
	// Fail before a ZIP64 count or offset could wrap and hide a track.
	if (hikes.length >= 65535 || offset + size >= 0xffffffff) throw new RangeError();
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054b50, true);
	end.setUint16(8, hikes.length, true);
	end.setUint16(10, hikes.length, true);
	end.setUint32(12, size, true);
	end.setUint32(16, offset, true);
	const contents = new Blob([...parts, ...index, end]);
	return { name: archiveName + '.zip', mimeType: 'application/zip', contents };
}
