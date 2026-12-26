// Only the two OpenHikes writers. Match local headers, descriptors, the
// directory and every byte between them. Never extract paths to disk.
import { checksum } from '../gpx-archive.ts';

export const maxBytes = 256 * 1024 * 1024;
export const maxEntry = 64 * 1024 * 1024;
export const maxHikes = 10000;
export type Unpack = (payload: Uint8Array, length: number) => Promise<Uint8Array>;

export function requireValid(condition: boolean): asserts condition {
	if (!condition) throw new Error('invalid');
}
export function fits(condition: boolean) {
	if (!condition) throw new Error('large');
}

function index(view: DataView) {
	const end = view.byteLength - 22;
	requireValid(
		view.getUint32(end, true) === 0x06054b50 &&
			view.getUint32(end + 4, true) === 0 &&
			view.getUint16(end + 20, true) === 0
	);
	const count = view.getUint16(end + 10, true);
	const start = view.getUint32(end + 16, true);
	requireValid(
		view.getUint16(end + 8, true) === count && start + view.getUint32(end + 12, true) === end
	);
	fits(count <= 2 * maxHikes + 2);
	return { count, start, end };
}
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function header(view: DataView, central: number, local: number) {
	const u16 = (at: number) => view.getUint16(at, true);
	const u32 = (at: number) => view.getUint32(at, true);
	requireValid(
		u32(central) === 0x02014b50 && u32(central + 42) === local && u32(local) === 0x04034b50
	);
	const compressed = method(view, local);
	const length = u16(local + 26);
	requireValid(length <= 128 && u16(local + 28) === 0 && u32(central + 32) === 0);
	const bytes = new Uint8Array(view.buffer);
	const same = (a: number, b: number, n: number) =>
		bytes.subarray(a, a + n).every((byte, i) => bytes[b + i] === byte);
	requireValid(
		same(local + 4, central + 6, 10) &&
			same(local + 26, central + 28, 4) &&
			same(local + 30, central + 46, length)
	);
	const path = utf8.decode(bytes.subarray(local + 30, local + 30 + length));
	const start = local + 30 + length;
	const end = start + u32(central + 20);
	const size = u32(central + 24);
	if (compressed) {
		requireValid(bytes.subarray(local + 14, local + 26).every((byte) => byte === 0));
		requireValid(u32(end) === 0x08074b50 && same(end + 4, central + 16, 12));
	} else requireValid(size === end - start && same(local + 14, central + 16, 12));
	return {
		path,
		start,
		end,
		size,
		compressed,
		crc: u32(central + 16),
		next: central + 46 + length
	};
}

export async function entries(file: Blob, unpack: Unpack) {
	fits(file.size <= maxBytes);
	const bytes = new Uint8Array(await file.arrayBuffer());
	const view = new DataView(bytes.buffer);
	const { count, start, end } = index(view);
	let central = start;
	let local = 0;
	let total = 0;
	const files = new Map<string, () => Promise<Uint8Array>>();
	for (let i = 0; i < count; i++) {
		const entry = header(view, central, local);
		total += entry.size;
		fits(entry.size <= maxEntry && total <= maxBytes);
		local = entry.end + (entry.compressed ? 16 : 0);
		central = entry.next;
		requireValid(local <= start && central <= end && !files.has(entry.path));
		files.set(entry.path, async () => {
			const data = bytes.subarray(entry.start, entry.end);
			const body = entry.compressed ? await unpack(data, entry.size) : data;
			requireValid(body.length === entry.size && checksum(body) === entry.crc);
			return body;
		});
	}
	requireValid(local === start && central === end);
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
