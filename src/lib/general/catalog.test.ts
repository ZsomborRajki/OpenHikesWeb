import { describe, expect, it } from 'vitest';
import { browserLanguage, counted, fill, LANGUAGES, type Catalog } from './catalog.ts';
import en from './catalogs/en.json' with { type: 'json' };

const catalogs = import.meta.glob<Catalog>('./catalogs/*.json', { eager: true, import: 'default' });

function fields(value: string) {
	expect(value.trim()).not.toBe('');
	expect(value.replace(/\{[a-zA-Z]+\}/g, '')).not.toMatch(/[{}<>]/);
	return value.match(/\{[a-zA-Z]+\}/g)?.sort() ?? [];
}

describe('the page’s words', () => {
	it('ships one catalog per supported language', () => {
		expect(Object.keys(catalogs).sort()).toEqual(
			Object.keys(LANGUAGES)
				.map((tag) => './catalogs/' + tag + '.json')
				.sort()
		);
		expect(Object.keys(LANGUAGES)).toHaveLength(19);
	});
	it.each(Object.keys(LANGUAGES))('%s has every key, placeholder and plural form', (tag) => {
		const text = catalogs['./catalogs/' + tag + '.json'];
		if (!text) throw new Error(tag);
		expect(Object.keys(text).sort()).toEqual(Object.keys(en).sort());
		expect(text.searchPrivacy).toContain(text.myHikes);
		expect(text.searchPrivacy).toContain('openhikes.app');
		expect(text.communityPrivacy).toContain(text.myHikes);
		expect(text.communityPrivacy).toContain('openhikes.app');
		const categories = new Intl.PluralRules(tag).resolvedOptions().pluralCategories.sort();
		for (const key of Object.keys(en) as (keyof Catalog)[]) {
			const original = en[key];
			const message = text[key];
			if (typeof original === 'string') {
				if (typeof message !== 'string') throw new Error(key);
				expect(fields(message), key).toEqual(fields(original));
			} else {
				if (typeof message === 'string') throw new Error(key);
				expect(Object.keys(message).sort(), key).toEqual(categories);
				for (const form of Object.values(message))
					expect(fields(form), key).toEqual(fields(original.other));
			}
		}
	});
	it.each(Object.keys(LANGUAGES))(
		'%s names both alternate routes with their visible button text',
		(tag) => {
			const t = catalogs['./catalogs/' + tag + '.json'];
			if (!t) throw new Error(tag);
			expect(t.takeWayTo).toContain(t.takeWay);
			expect(t.takeWayBack).toContain(t.takeWay);
		}
	);
	it('uses the first supported preference, recognizes regions and ignores invalid tags', () => {
		expect(browserLanguage(['%', 'zh', 'de-AT', 'it']).language).toBe('de');
		expect(browserLanguage(['en-CA', 'fr']).language).toBe('en');
		expect(browserLanguage(['pt']).language).toBe('pt-BR');
		expect(browserLanguage(['pt-BR']).language).toBe('pt-BR');
		expect(browserLanguage(['pt-PT']).language).toBe('pt-PT');
		expect(browserLanguage(['pt-AO']).language).toBe('pt-PT');
		expect(browserLanguage(['zh']).language).toBe('en');
	});
	it('substitutes names only once, regardless of order or punctuation', () => {
		expect(fill('{b} {a}', { a: '$&', b: '<img>{a}' })).toBe('<img>{a} $&');
	});
	it('chooses by the language’s cardinal rule and falls back to other', () => {
		const forms = { one: 'one', few: 'few', many: 'many', other: '{count}' };
		expect([1, 2, 5, 21, 22].map((n) => counted(forms, n, 'ru'))).toEqual([
			'one',
			'few',
			'many',
			'one',
			'few'
		]);
		expect(counted(forms, 1, 'ja')).toBe('1');
		expect(counted({ other: '{count}' }, 1, 'de')).toBe('1');
	});
});
