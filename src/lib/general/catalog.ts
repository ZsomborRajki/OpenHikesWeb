import type english from './catalogs/en.json';

export const LANGUAGES = {
	cs: 'Čeština',
	de: 'Deutsch',
	el: 'Ελληνικά',
	en: 'English',
	es: 'Español',
	fr: 'Français',
	hr: 'Hrvatski',
	hu: 'Magyar',
	it: 'Italiano',
	ja: '日本語',
	nl: 'Nederlands',
	pl: 'Polski',
	'pt-BR': 'Português (Brasil)',
	'pt-PT': 'Português (Portugal)',
	ro: 'Română',
	ru: 'Русский',
	sv: 'Svenska',
	tr: 'Türkçe',
	uk: 'Українська'
};
export type Language = keyof typeof LANGUAGES;
type Plurals = Readonly<Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }>;
export type Catalog = {
	readonly [Key in keyof typeof english]: (typeof english)[Key] extends string ? string : Plurals;
};
export type Label = { [K in keyof Catalog]: Catalog[K] extends string ? K : never }[keyof Catalog];

export function supported(value: string): value is Language {
	return Object.hasOwn(LANGUAGES, value);
}

export function browserLanguage(preferences: readonly string[]): {
	language: Language;
	tag: string;
} {
	for (const tag of preferences) {
		try {
			const locale = new Intl.Locale(tag);
			const language = locale.language;
			if (language === 'pt')
				return { language: locale.maximize().region === 'BR' ? 'pt-BR' : 'pt-PT', tag };
			if (supported(language)) return { language, tag };
		} catch {
			// Ignore a malformed preference and try the next language.
		}
	}
	return { language: 'en', tag: 'en' };
}

// One pass, including when a name itself contains braces or replacement syntax.
export function fill(template: string, values: Readonly<Record<string, string | number>>): string {
	return template.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key]));
}

export function counted(
	forms: Plurals,
	count: number,
	locale: string,
	values: Readonly<Record<string, string>> = {}
) {
	const category = new Intl.PluralRules(locale).select(count);
	return fill(forms[category] ?? forms.other, { ...values, count: count.toLocaleString(locale) });
}
