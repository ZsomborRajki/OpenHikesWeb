//
// The writing half of the packed format, as the app's writer has it
// (PackedBytes.swift:55-185): what the suites and `scripts/square-fixtures.ts`
// build squares with. The site itself only reads them.
//

import { deflateRawSync } from 'node:zlib';

const GROUP = 128;

/** `value`, a whole number from 0, as unsigned LEB128. */
export function varint(value: number): number[] {
	const bytes: number[] = [];
	let remaining = value;
	while (remaining >= GROUP) {
		bytes.push((remaining % GROUP) + GROUP);
		remaining = Math.floor(remaining / GROUP);
	}
	bytes.push(remaining);
	return bytes;
}

/** A signed step, zigzag-encoded: 0, −1, 1, −2 … as 0, 1, 2, 3 … */
export function step(value: number): number[] {
	return varint(value < 0 ? -value * 2 - 1 : value * 2);
}

/** A string as its length and its UTF-8. */
function string(text: string): number[] {
	const bytes = new TextEncoder().encode(text);
	return [...varint(bytes.length), ...bytes];
}

/** Every string of `table`, counted. */
export function strings(table: readonly string[]): number[] {
	return [...varint(table.length), ...table.flatMap(string)];
}

/** An envelope around `payload`, with each of its fields as given. */
export function envelope(fields: {
	readonly magic: string;
	readonly version: number;
	readonly method: number;
	readonly length: number;
	readonly payload: Uint8Array | readonly number[];
}): Uint8Array {
	return Uint8Array.from([
		...Array.from(fields.magic, (letter) => letter.charCodeAt(0)),
		fields.version,
		fields.method,
		...varint(fields.length),
		...fields.payload
	]);
}

/** The file the app writes around `body`: packed when that makes it smaller, stored otherwise. */
export function packedFile(magic: string, version: number, body: Uint8Array): Uint8Array {
	const packed = deflateRawSync(body);
	return packed.length < body.length
		? envelope({ magic, version, method: 1, length: body.length, payload: packed })
		: envelope({ magic, version, method: 0, length: body.length, payload: body });
}
