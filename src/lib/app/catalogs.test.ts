import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { openLanguage } from './catalogs.ts';

describe('the catalog asset', () => {
	afterEach(() => vi.unstubAllGlobals());

	it.each([
		null,
		{},
		{ ...en, editRoute: undefined },
		{ ...en, weather0: ' ' },
		{ ...en, searchCount: { one: 'One' } },
		{ ...en, searchCount: { other: null } }
	])('keeps the current catalog for a broken response %#', async (broken) => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(Response.json(en))
			.mockResolvedValueOnce(Response.json(broken))
			.mockResolvedValueOnce(Response.json({ ...en, map: 'Karte' }));
		vi.stubGlobal('fetch', fetch);
		const language = await openLanguage(['en']);
		await language.choose('de');
		expect(language.failed).toBe('de');
		expect(language.text.map).toBe(en.map);
		await language.choose('de');
		expect(language.text.map).toBe('Karte');
	});

	it('can open in English when all JSON requests fail', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
		const language = await openLanguage(['ja']);
		expect(language.language).toBe('en');
		expect(language.text).toEqual(en);
		expect(language.failed).toBe('auto');
	});
});
