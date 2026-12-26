import type { Catalog, Language } from '#lib/general/catalog.ts';
import { LanguageSettings } from '#lib/general/language.svelte.ts';

// Ship only the asset addresses in the shell. A failed request stays
// retryable in the same page, including while editing a local GPX file.
const catalogs = import.meta.glob<string>('../general/catalogs/*.json', {
	query: '?url&no-inline',
	eager: true,
	import: 'default'
});

declare const __CATALOG_SCHEMA__: Readonly<Record<string, boolean>>;

function message(value: unknown): value is string {
	return typeof value === 'string' && value.trim() !== '';
}

function validCatalog(value: unknown): value is Catalog {
	if (!value || typeof value !== 'object') return false;
	const entries = value as Record<string, unknown>;
	return Object.entries(__CATALOG_SCHEMA__).every(([key, singular]) => {
		const part = entries[key];
		if (singular) return message(part);
		return (
			!!part && typeof part === 'object' && 'other' in part && Object.values(part).every(message)
		);
	});
}

async function read(language: Language): Promise<Catalog> {
	const url = catalogs['../general/catalogs/' + language + '.json'];
	if (!url) throw new Error('Missing catalog');
	const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
	if (!response.ok) throw new Error('Missing catalog');
	const text: unknown = await response.json();
	if (!validCatalog(text)) throw new Error('Invalid catalog');
	return text;
}

export function openLanguage(preferences: readonly string[]) {
	return LanguageSettings.open(preferences, async (language) => {
		try {
			return await read(language);
		} catch (error) {
			// English is also available as a lazy module if JSON assets are unavailable.
			if (language === 'en') return (await import('../general/catalogs/en.json')).default;
			throw error;
		}
	});
}
