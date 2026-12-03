import { describe, expect, it } from 'vitest';
import {
	boundedText,
	boundedTitle,
	TITLE_CHARACTERS,
	trimmedAsTheAppTrims
} from './bounded-text.ts';

describe('bounded text', () => {
	it('trims what Swift trims, and keeps a byte-order mark', () => {
		expect(trimmedAsTheAppTrims(' \t Kühroint  \u0085')).toBe('Kühroint');
		expect(trimmedAsTheAppTrims('﻿')).toBe('﻿');
	});

	it('keeps a title that fits, trimmed', () => {
		expect(boundedTitle('  Watzmannhaus  ')).toBe('Watzmannhaus');
	});

	it.each([[null], [undefined], [''], [' \n\t ']])('makes no title of %j', (raw) => {
		expect(boundedTitle(raw)).toBeNull();
	});

	it('cuts a long title at 128 characters a reader sees, never inside one', () => {
		const family = '👨‍👩‍👧‍👦';

		expect(boundedTitle('a'.repeat(200))).toBe('a'.repeat(TITLE_CHARACTERS));
		expect(boundedTitle(family.repeat(130))).not.toContain('\ud83d‍');
	});

	it('drops whole characters past the app’s byte budget, and trims what the cut leaves', () => {
		const family = '👨‍👩‍👧‍👦';
		const bounded = boundedTitle(family.repeat(130)) ?? '';

		expect(new TextEncoder().encode(bounded).length).toBeLessThanOrEqual(512);
		expect(bounded).toBe(family.repeat(20));
		expect(boundedTitle(`${'a'.repeat(127)} b`)).toBe('a'.repeat(127));
	});

	it('holds any text to its own bound, as a note or a description is held', () => {
		expect(boundedText(` ${'b'.repeat(2000)} `, 1024)).toBe('b'.repeat(1024));
		expect(boundedText('  ', 1024)).toBeNull();
	});
});
