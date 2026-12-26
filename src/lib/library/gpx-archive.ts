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

// A Blob per entry lets a large backup release each hike's JSON and XML
// before reading the next record.
export class ZipWriter {
	readonly #parts: BlobPart[] = [];
	readonly #index: BlobPart[] = [];
	#offset = 0;
	#size = 0;
	#count = 0;
	get bytes() {
		return this.#size + this.#offset + 22;
	}

	add(path: string, text: string) {
		const encoder = new TextEncoder();
		const name = encoder.encode(path);
		const data = encoder.encode(text);
		const { local, directory } = headers(name, data, this.#offset);
		this.#parts.push(local, name, new Blob([data]));
		this.#index.push(directory, name);
		this.#offset += local.byteLength + name.length + data.length;
		this.#size += directory.byteLength + name.length;
		this.#count++;
		return data.length;
	}

	finish() {
		// Fail before a ZIP64 count or offset could wrap and hide a track.
		if (this.#count >= 65535 || this.bytes >= 0xffffffff) throw new RangeError();
		const end = new DataView(new ArrayBuffer(22));
		end.setUint32(0, 0x06054b50, true);
		end.setUint16(8, this.#count, true);
		end.setUint16(10, this.#count, true);
		end.setUint32(12, this.#size, true);
		end.setUint32(16, this.#offset, true);
		return new Blob([...this.#parts, ...this.#index, end]);
	}
}

export function gpxArchive(hikes: readonly LibraryHike[]) {
	const archive = new ZipWriter();
	for (const [i, hike] of hikes.entries()) {
		const file = gpxFile(hike);
		const stem = Array.from(file.name.slice(0, -4)).slice(0, 58).join('');
		archive.add(String(i + 1) + ' ' + stem + '.gpx', file.contents);
	}
	return { name: 'My Hikes.zip', mimeType: 'application/zip', contents: archive.finish() };
}
