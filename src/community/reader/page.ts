import type { Fields } from '#lib/hikes/document-fields.ts';
import { check, fields, json, list, required } from '../mirror/checks.ts';

export class BadRequest extends Error {}

export function accept(condition: boolean): asserts condition {
	if (!condition) throw new BadRequest();
}

export function only(body: Fields, ...keys: string[]) {
	accept(Object.keys(body).every((key) => keys.includes(key)));
}

export async function bodyOf(request: Request) {
	const cap = 64 * 1024;
	accept(
		request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() === 'application/json'
	);
	const stream = request.body?.getReader();
	accept(stream !== undefined && Number(request.headers.get('content-length')) <= cap);
	const bytes = new Uint8Array(cap);
	let offset = 0;
	for (;;) {
		const chunk = await stream.read();
		if (chunk.done) break;
		if (offset + chunk.value.length > cap) {
			await stream.cancel();
			throw new BadRequest();
		}
		bytes.set(chunk.value, offset);
		offset += chunk.value.length;
	}
	try {
		return fields(json(bytes.subarray(0, offset)));
	} catch {
		throw new BadRequest();
	}
}

export function identifier(value: unknown) {
	accept(
		typeof value === 'string' &&
			value.length <= 255 &&
			value.trim().length > 0 &&
			!value.includes('\0') &&
			value.isWellFormed()
	);
	return value;
}

export function encode(parts: readonly unknown[]) {
	const bytes = new TextEncoder().encode(JSON.stringify(parts));
	return btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '');
}

export function decode(value: unknown) {
	accept(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,4096}$/.test(value));
	try {
		const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
		const parts = list(json(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
		check(encode(parts) === value);
		return parts;
	} catch {
		throw new BadRequest();
	}
}

interface Key {
	order: number;
	id: string;
}
export interface Page {
	limit: number;
	after: Key | null;
	next(key: Key): Promise<string>;
}

export type Sign = (data: Uint8Array) => Promise<string>;

function sameToken(a: string, b: string) {
	const left = new TextEncoder().encode(a);
	const right = new TextEncoder().encode(b);
	let diff = left.length ^ right.length;
	for (let i = 0; i < Math.max(left.length, right.length); i++)
		diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
	return diff === 0;
}

export async function page(body: Fields, query: readonly unknown[], sign: Sign): Promise<Page> {
	const { limit = 20, cursor } = body;
	accept(typeof limit === 'number' && Number.isInteger(limit) && limit > 0 && limit <= 50);
	const signature = (order: number, id: string) =>
		sign(new TextEncoder().encode(JSON.stringify(['v1', query, order, id])));
	const next = async ({ order, id }: Key) =>
		encode([order, id, required(await signature(order, id))]);
	let after = null;
	if (cursor !== undefined) {
		const parts = decode(cursor);
		const [order, name] = parts;
		accept(typeof name === 'string' && name.length <= 257);
		const id = name;
		accept(parts.length === 3 && typeof order === 'number' && Number.isFinite(order));
		accept(typeof cursor === 'string' && sameToken(await next({ order, id }), cursor));
		after = { order, id };
	}
	return { limit, next, after };
}

export async function result<T extends { id: string }>(items: T[], p: Page, key: (item: T) => Key) {
	const last = items[p.limit - 1];
	const next = last && items.length > p.limit ? await p.next(key(last)) : null;
	return { items: items.slice(0, p.limit), next };
}
