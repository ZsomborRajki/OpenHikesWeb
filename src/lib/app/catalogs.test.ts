import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { openLanguage } from './catalogs.ts';

describe('the catalog asset', () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('opens in English if the preferred catalog stalls and ignores the late reply', async () => {
		vi.useFakeTimers();
		const first = Promise.withResolvers<Response>();
		const fetch = vi
			.fn()
			.mockReturnValueOnce(first.promise)
			.mockResolvedValueOnce(Response.json(en));
		vi.stubGlobal('fetch', fetch);
		const opening = openLanguage(['ja']);
		await vi.advanceTimersByTimeAsync(3000);
		expect(fetch).toHaveBeenCalledTimes(2);
		const language = await opening;
		expect(language?.failed).toBe('auto');
		first.resolve(Response.json({ ...en, map: '地図' }));
		await vi.runAllTimersAsync();
		expect(language?.text.map).toBe(en.map);
	});

	it('can return to English when only its bundled copy is available', async () => {
		const fetch = vi
			.fn()
			.mockImplementation((url: string) =>
				Promise.resolve(
					url.includes('de.')
						? Response.json({ ...en, map: 'Karte' })
						: new Response(null, { status: 503 })
				)
			);
		vi.stubGlobal('fetch', fetch);
		const language = await openLanguage(['en']);
		if (!language) throw new Error('Missing catalog');
		await language.choose('de');
		expect(language.text.map).toBe('Karte');
		await language.choose('auto');
		expect(language.failed).toBeUndefined();
		expect(language.text.map).toBe(en.map);
	});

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
		if (!language) throw new Error('Missing catalog');
		await language.choose('de');
		expect(language.failed).toBe('de');
		expect(language.text.map).toBe(en.map);
		await language.choose('de');
		expect(language.text.map).toBe('Karte');
	});

	it('can open in English when all JSON requests fail', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
		const language = await openLanguage(['ja']);
		if (!language) throw new Error('Missing catalog');
		expect(language.language).toBe('en');
		expect(language.text).toEqual(en);
		expect(language.failed).toBe('auto');
	});
});
