// Only the two OpenHikes writers. Match local headers, descriptors, the
// directory and every byte between them. Never extract paths to disk.
import { checksum } from '../gpx-archive.ts';

export const maxBytes = 384 * 1024 * 1024;
export const maxEntry = 192 * 1024 * 1024;
export const maxHikes = 10000;
export type Unpack = (payload: Uint8Array, length: number) => Promise<Uint8Array>;

export function requireValid(condition: boolean): asserts condition {
	if (!condition) throw new Error('invalid');
}
export function fits(condition: boolean) {
	if (!condition) throw new Error('large');
}

function index(view: DataView, size: number) {
	const end = view.byteLength - 22;
	requireValid(
		view.getUint32(end, true) === 0x06054b50 &&
			view.getUint32(end + 4, true) === 0 &&
			view.getUint16(end + 20, true) === 0
	);
	const count = view.getUint16(end + 10, true);
	const start = view.getUint32(end + 16, true);
	requireValid(
		view.getUint16(end + 8, true) === count && start + view.getUint32(end + 12, true) === size - 22
	);
	fits(count <= 2 * maxHikes + 2);
	fits(size - 22 - start <= count * (46 + 128));
	return { count, start };
}
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function header(view: DataView, central: number, local: number) {
	const u16 = (at: number) => view.getUint16(at, true);
	const u32 = (at: number) => view.getUint32(at, true);
	requireValid(u32(central) === 0x02014b50 && u32(central + 42) === local);
	const compressed = method(view, central + 2);
	const length = u16(central + 28);
	requireValid(length <= 128 && u16(central + 30) === 0 && u32(central + 32) === 0);
	const bytes = new Uint8Array(view.buffer);
	const path = utf8.decode(bytes.subarray(central + 46, central + 46 + length));
	const start = 30 + length;
	const end = start + u32(central + 20);
	const size = u32(central + 24);
	const next = central + 46 + length;
	const after = local + end + (compressed ? 16 : 0);
	async function read(file: Blob, unpack: Unpack) {
		const part = new Uint8Array(await file.slice(local, after).arrayBuffer());
		const source = new DataView(part.buffer);
		const same = (a: number, b: number, n: number) =>
			part.subarray(a, a + n).every((byte, i) => bytes[central + b + i] === byte);
		requireValid(
			source.getUint32(0, true) === 0x04034b50 &&
				same(4, 6, 10) &&
				same(26, 28, 4) &&
				same(30, 46, length)
		);
		if (compressed) {
			requireValid(part.subarray(14, 26).every((byte) => byte === 0));
			requireValid(source.getUint32(end, true) === 0x08074b50 && same(end + 4, 16, 12));
		} else requireValid(size === end - start && same(14, 16, 12));
		const data = part.subarray(start, end);
		const body = compressed ? await unpack(data, size) : data;
		requireValid(body.length === size && checksum(body) === u32(central + 16));
		return body;
	}
	return { path, size, after, next, read, compressed };
}

export async function entries(file: Blob, unpack: Unpack) {
	fits(file.size <= maxBytes);
	// Keep only the directory in memory while reading individual members.
	const end = file.size - 22;
	const { count, start } = index(new DataView(await file.slice(end).arrayBuffer()), file.size);
	const view = new DataView(await file.slice(start, end).arrayBuffer());
	let central = 0;
	let local = 0;
	let total = 0;
	const files = new Map<string, () => Promise<Uint8Array>>();
	for (let i = 0; i < count; i++) {
		const entry = header(view, central, local);
		total += entry.size;
		fits(entry.size <= (entry.compressed ? 64 * 1024 * 1024 : maxEntry) && total <= maxBytes);
		local = entry.after;
		central = entry.next;
		requireValid(local <= start && central <= view.byteLength && !files.has(entry.path));
		files.set(entry.path, () => entry.read(file, unpack));
	}
	requireValid(local === start && central === view.byteLength);
	const paths = Array.from(files.keys());
	async function take(path: string) {
		const read = files.get(path);
		requireValid(read !== undefined);
		files.delete(path);
		return read();
	}
	return { paths, take, read: async (path: string) => utf8.decode(await take(path)) };
}
export type Zip = Awaited<ReturnType<typeof entries>>;

function method(view: DataView, local: number) {
	const flags = view.getUint16(local + 6, true);
	const compressed = flags === 0x808;
	requireValid(
		view.getUint16(local + 4, true) === 20 &&
			(compressed || flags === 0x800) &&
			view.getUint16(local + 8, true) === (compressed ? 8 : 0)
	);
	return compressed;
}
