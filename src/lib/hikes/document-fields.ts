//
// Reading the fields of JSON a stranger wrote, each against its rule.
//
// A rule that fails throws `UnreadableDocument` with the path of the field
// and what was wrong with it, and `share-document.ts` turns that into an
// outcome at its one entry point: nothing outside this folder sees the
// exception. The reason is for whoever is debugging an encoder, never for a
// hiker.
//

/** A JSON object, as far as the reader knows it. */
export type Fields = Readonly<Record<string, unknown>>;

export class UnreadableDocument extends Error {}

/** The bounds of a piece of text, counted in what a reader sees as characters. */
export interface TextRule {
	readonly minimum: number;
	readonly maximum: number;
}

export function fail(path: string, problem: string): never {
	throw new UnreadableDocument(`${path} ${problem}`);
}

/** `value` as an object, which an array and `null` are not. */
export function objectAt(value: unknown, path: string): Fields {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		fail(path, 'is not an object');
	}
	return value as Fields;
}

export function arrayAt(fields: Fields, key: string, path: string): readonly unknown[] {
	const value = fields[key];
	if (!Array.isArray(value)) fail(`${path}.${key}`, 'is not an array');
	return value;
}

export function booleanAt(fields: Fields, key: string, path: string): boolean {
	const value = fields[key];
	if (typeof value !== 'boolean') fail(`${path}.${key}`, 'is not true or false');
	return value;
}

/**
 * What the app trims off a text before it measures it: Swift's
 * `.whitespacesAndNewlines`, which is Unicode's separators (`Z*`), U+0009
 * to U+000D and U+0085. Not JavaScript's `trim()`, which also takes U+FEFF:
 * a name the app sent as a lone byte-order mark would come to nothing here
 * and fail its "1 character at least".
 */
const APP_WHITESPACE = /^[\p{Z}\t\n\v\f\r\u0085]+|[\p{Z}\t\n\v\f\r\u0085]+$/gu;

/** A string, trimmed as the app trims it, within `rule`. */
export function textAt(fields: Fields, key: string, path: string, rule: TextRule): string {
	const value = fields[key];
	if (typeof value !== 'string') fail(`${path}.${key}`, 'is not a string');
	const text = value.replace(APP_WHITESPACE, '');
	const length = characterCount(text, rule.maximum);
	if (length < rule.minimum || length > rule.maximum) {
		fail(`${path}.${key}`, `is not ${String(rule.minimum)}–${String(rule.maximum)} characters`);
	}
	return text;
}

/** `null`, or a string within `rule`. The key must be there either way. */
export function optionalTextAt(
	fields: Fields,
	key: string,
	path: string,
	rule: TextRule
): string | null {
	presentAt(fields, key, path);
	return fields[key] === null ? null : textAt(fields, key, path, rule);
}

/** A string, untrimmed and uncounted, when one of the codecs reads it next. */
export function rawStringAt(fields: Fields, key: string, path: string): string {
	const value = fields[key];
	if (typeof value !== 'string') fail(`${path}.${key}`, 'is not a string');
	return value;
}

export function optionalRawStringAt(fields: Fields, key: string, path: string): string | null {
	presentAt(fields, key, path);
	return fields[key] === null ? null : rawStringAt(fields, key, path);
}

/** A finite number at least `minimum`. */
export function numberAt(fields: Fields, key: string, path: string, minimum: number): number {
	const value = fields[key];
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		fail(`${path}.${key}`, 'is not a number');
	}
	if (value < minimum) fail(`${path}.${key}`, `is below ${String(minimum)}`);
	return value;
}

export function optionalNumberAt(
	fields: Fields,
	key: string,
	path: string,
	minimum: number
): number | null {
	presentAt(fields, key, path);
	return fields[key] === null ? null : numberAt(fields, key, path, minimum);
}

/** A key the document must carry, even when its value is `null`. */
function presentAt(fields: Fields, key: string, path: string): void {
	if (!Object.hasOwn(fields, key)) fail(`${path}.${key}`, 'is missing');
}

/**
 * How many characters a reader sees in `text`, counting no further than one
 * past `limit`: a document can hold a megabyte of title, and segmenting all
 * of it only to refuse it would be the slowest part of reading it.
 */
function characterCount(text: string, limit: number): number {
	const segments = new Intl.Segmenter().segment(text)[Symbol.iterator]();
	let count = 0;
	while (count <= limit && segments.next().done !== true) count += 1;
	return count;
}
