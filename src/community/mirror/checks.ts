import { objectAt, numberAt, type Fields } from '#lib/hikes/document-fields.ts';

export function check(valid: boolean): asserts valid {
	if (!valid) throw new Error('Unverified community item');
}

export function fields(value: unknown): Fields {
	return objectAt(value, 'record');
}
export function number(value: unknown): number {
	return numberAt({ value }, 'value', 'record', -Infinity);
}
export function list(value: unknown): readonly unknown[] {
	check(Array.isArray(value));
	return value;
}
export function string(value: unknown): string {
	check(typeof value === 'string');
	return value;
}
export function required(value: unknown): string {
	const text = string(value);
	check(text.trim().length > 0 && !text.includes('\0'));
	return text;
}
export function position(raw: Fields) {
	return { latitude: number(raw.latitude), longitude: number(raw.longitude) };
}
export function json(bytes: Uint8Array): unknown {
	return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}
