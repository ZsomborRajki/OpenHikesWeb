import { describe, it, expect } from 'vitest';
import { recordJson, smallJson } from './json.ts';
describe('Backup JSON', () => {
	it('ignores delimiters and escaped quotes inside text', () => {
		const text = { notes: 'a "\\ {} ['.repeat(256) };
		expect(recordJson(JSON.stringify(text))).toEqual(text);
	});
	it('bounds nesting, strings, array lengths and object widths before parsing', () => {
		for (const bad of [
			'['.repeat(33),
			JSON.stringify('a'.repeat(131073)),
			'[' + '0,'.repeat(1000000),
			'{' + '"key":0,'.repeat(1024)
		])
			expect(() => recordJson(bad)).toThrow('large');
		expect(() => smallJson(' '.repeat(65537))).toThrow('large');
		expect(() => recordJson('}')).toThrow('invalid');
	});
});
