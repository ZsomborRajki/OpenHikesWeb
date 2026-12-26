import { gpxFile } from '#lib/hikes/gpx/gpx-writer.ts';
import type { LibraryHike } from './hike-library.ts';

// Stored ZIP entries keep export offline and avoid prompting for multiple
// downloads. The prefix also distinguishes equal names on case-insensitive disks.
const table = Uint32Array.from({ length: 256 }, (_, value) => {
	for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
	return value;
});
export function checksum(bytes: Uint8Array) {
	let crc = 0xffffffff;
	for (const byte of bytes) crc = (crc >>> 8) ^ (table[(crc ^ byte) & 255] ?? 0);
	return (crc ^ 0xffffffff) >>> 0;
}

function headers(name: Uint8Array, data: Blob, crc: number, offset: number) {
	const local = new DataView(new ArrayBuffer(30));
	local.setUint32(0, 0x04034b50, true);
	local.setUint16(4, 20, true);
	local.setUint16(6, 0x800, true); // UTF-8
	local.setUint16(12, 33, true); // DOS epoch
	local.setUint32(14, crc, true);
	local.setUint32(18, data.size, true);
	local.setUint32(22, data.size, true);
	local.setUint16(26, name.length, true);
	const directory = new DataView(new ArrayBuffer(46));
	directory.setUint32(0, 0x02014b50, true);
	directory.setUint16(4, 20, true);
	new Uint8Array(directory.buffer).set(new Uint8Array(local.buffer, 4), 6);
	directory.setUint32(42, offset, true);
	return { local, directory };
}

// A Blob per entry lets a large backup release each hike's JSON and XML
// before reading the next record.
export class ZipWriter {
	readonly #entries: { name: Uint8Array<ArrayBuffer>; data: Blob; crc: number }[] = [];
	#bytes = 22;
	get bytes() {
		return this.#bytes;
	}
	add(path: string, text: string | Uint8Array<ArrayBuffer>, first = false) {
		const encoder = new TextEncoder();
		const name = encoder.encode(path);
		const data = typeof text === 'string' ? encoder.encode(text) : text;
		const entry = { name, data: new Blob([data]), crc: checksum(data) };
		if (first) this.#entries.unshift(entry);
		else this.#entries.push(entry);
		this.#bytes += 76 + 2 * name.length + data.length;
		return data.length;
	}
	finish() {
		const count = this.#entries.length;
		if (count >= 65535 || this.bytes >= 0xffffffff) throw new RangeError();
		const parts: BlobPart[] = [];
		const index: BlobPart[] = [];
		let offset = 0;
		for (const { name, data, crc } of this.#entries) {
			const { local, directory } = headers(name, data, crc, offset);
			parts.push(local, name, data);
			index.push(directory, name);
			offset += local.byteLength + name.length + data.size;
		}
		const end = new DataView(new ArrayBuffer(22));
		end.setUint32(0, 0x06054b50, true);
		end.setUint16(8, count, true);
		end.setUint16(10, count, true);
		end.setUint32(12, this.bytes - offset - 22, true);
		end.setUint32(16, offset, true);
		return new Blob([...parts, ...index, end]);
	}
}

export function gpxArchive(hikes: readonly LibraryHike[], archiveName = 'My Hikes') {
	const archive = new ZipWriter();
	for (const [i, hike] of hikes.entries()) {
		const file = gpxFile(hike);
		const stem = Array.from(file.name.slice(0, -4)).slice(0, 58).join('');
		archive.add(String(i + 1) + ' ' + stem + '.gpx', file.contents);
	}
	return { name: archiveName + '.zip', mimeType: 'application/zip', contents: archive.finish() };
}
