// Bound the parse itself, before creating arrays, nested objects or a
// million-key dictionary. Each hike's route and original can both have
// 500,000 imported points. Leave room for an edit that adds more.
// Ordinary JSON syntax is still checked by JSON.parse.
import { fits, requireValid } from './zip.ts';

export function checkJson(text: string) {
	const widths = [0];
	let containers = 0;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (c === '"') {
			i = stringEnd(text, i);
		} else if (c === '{' || c === '[') {
			fits(++containers <= 1600000 && widths.length <= 32);
			widths.push(c === '{' ? 1024 : 1000000);
		} else if (c === '}' || c === ']') {
			requireValid(widths.length > 1);
			widths.pop();
		} else if (c === ',') {
			const last = widths.length - 1;
			const left = (widths[last] ?? 0) - 1;
			fits(left > 0);
			widths[last] = left;
		}
	}
}

export function recordJson(text: string): unknown {
	checkJson(text);
	return JSON.parse(text) as unknown;
}
export function smallJson(text: string): unknown {
	// Android LibraryArchiveLimits.STANDARD_MAX_MANIFEST_BYTES.
	fits(text.length <= 65536);
	return recordJson(text);
}

function stringEnd(text: string, start: number) {
	for (let i = start + 1; i < text.length; i++) {
		if (text[i] === '\\') i++;
		else if (text[i] === '"') {
			fits(i - start <= 128 * 1024);
			return i;
		}
	}
	throw new Error('invalid');
}
