import { describe, expect, it } from 'vitest';
import en from './catalogs/en.json' with { type: 'json' };
import { LanguageSettings } from './language.svelte.ts';
import { UnitSettings } from './unit-settings.svelte.ts';

describe('the language of a page', () => {
	it('keeps browser formats in automatic mode and keeps unit defaults when the language changes', async () => {
		const reads: string[] = [];
		const language = await LanguageSettings.open(['en-CA'], (tag) => {
			reads.push(tag);
			return Promise.resolve({ ...en, language: tag });
		});
		const units = new UnitSettings('en-CA', () => language.locale);
		expect(language.choice).toBe('auto');
		expect(units.format.locale).toBe('en-CA');
		expect(language.count(language.text.matchingTrails, 1)).toBe('1 trail matches.');
		await language.choose('de');
		expect(language.language).toBe('de');
		expect(language.text.language).toBe('de');
		expect(units.format.locale).toBe('de');
		expect(units.defaults.road).toBe('metric');
		await language.choose('de');
		await language.choose('__proto__');
		await language.choose('auto');
		expect(language.locale).toBe('en-CA');
		expect(reads).toEqual(['en', 'de', 'en']);
	});
	it('keeps the active screen on a failed switch and permits a retry', async () => {
		let offline = true;
		const language = await LanguageSettings.open(['fr'], (tag) =>
			offline && tag !== 'en'
				? Promise.reject(new Error())
				: Promise.resolve({ ...en, language: tag })
		);
		expect(language.failed).toBe('auto');
		expect(language.language).toBe('en');
		await language.choose('ja');
		expect(language.failed).toBe('ja');
		expect(language.choice).toBe('en');
		expect(language.text.language).toBe('en');
		offline = false;
		await language.choose('auto');
		expect(language.failed).toBeUndefined();
		expect(language.language).toBe('fr');
	});
	it.each([true, false])(
		'discards late results after a new choice, including failure %s',
		async (failure) => {
			const first = Promise.withResolvers<typeof en>();
			const language = await LanguageSettings.open([], (tag) =>
				tag === 'de' ? first.promise : Promise.resolve({ ...en, language: tag })
			);
			const pending = language.choose('de');
			expect(language.pending).toBe(true);
			expect(language.choice).toBe('de');
			await language.choose('ja');
			if (failure) first.reject(new Error());
			else first.resolve(en);
			await pending;
			expect(language.language).toBe('ja');
			expect(language.text.language).toBe('ja');
			expect(language.pending).toBe(false);
			expect(language.failed).toBeUndefined();
		}
	);
});
