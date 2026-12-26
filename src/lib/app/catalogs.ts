import type { Catalog, Language } from '#lib/general/catalog.ts';
import { keepTranslation } from './offline-shell.ts';
import { LanguageSettings } from '#lib/general/language.svelte.ts';

// Ship only the asset addresses in the shell. A failed request stays
// retryable in the same page, including while editing a local GPX file.
const catalogs = import.meta.glob<string>('../general/catalogs/*.json', {
	query: '?url&no-inline',
	eager: true,
	import: 'default'
});

function catalogUrl(language: Language) {
	return catalogs['../general/catalogs/' + language + '.json'];
}

export async function keepCatalog(version: string, language: LanguageSettings) {
	const url = catalogUrl(language.language);
	if (!url) return;
	try {
		await keepTranslation(caches, version, url, language.text);
	} catch {
		// Storage may be disabled or full. Keep using the loaded catalog.
	}
}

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

async function read(language: Language, signal: AbortSignal): Promise<Catalog> {
	const url = catalogUrl(language);
	if (!url) throw new Error('Missing catalog');
	const response = await fetch(url, { signal });
	if (!response.ok) throw new Error('Missing catalog');
	const text: unknown = await response.json();
	if (!validCatalog(text)) throw new Error('Invalid catalog');
	return text;
}

// Keep the retry screen independent of both JSON and lazy JavaScript assets.
declare const __CATALOG_RETRY__: Pick<Catalog, 'languageFailed' | 'tryAgain'>;
export const retryText = __CATALOG_RETRY__;

// A stalled download must still leave time for English. The fallback
// module cannot be aborted, but its result can be ignored after the deadline.
async function within(milliseconds: number, load: (signal: AbortSignal) => Promise<Catalog>) {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), milliseconds);
	const expired = new Promise<never>((_, reject) => {
		controller.signal.addEventListener('abort', () => reject(new Error('Catalog timeout')), {
			once: true
		});
	});
	try {
		return await Promise.race([load(controller.signal), expired]);
	} finally {
		clearTimeout(timeout);
	}
}

async function catalog(language: Language, opening: boolean) {
	// At startup allow at most three seconds across the preferred language,
	// English JSON and the separate English module. An edit stays usable
	// while a later selection is pending, so allow a slower connection then.
	if (language !== 'en') return within(opening ? 1200 : 8000, (signal) => read(language, signal));
	try {
		return await within(opening ? 1000 : 6000, (signal) => read('en', signal));
	} catch {
		return within(
			opening ? 800 : 2000,
			async () => (await import('../general/catalogs/en.json')).default
		);
	}
}

export async function openLanguage(preferences: readonly string[]) {
	try {
		return await LanguageSettings.open(
			preferences,
			(tag) => catalog(tag, false),
			(tag) => catalog(tag, true)
		);
	} catch {
		return null;
	}
}
