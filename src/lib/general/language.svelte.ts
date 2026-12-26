import { createContext } from 'svelte';
import { browserLanguage, supported, counted, type Catalog, type Language } from './catalog.ts';

type ReadCatalog = (language: Language) => Promise<Catalog>;
type Choice = Language | 'auto';

// The layout lives as long as this tab's page. A late response cannot
// overwrite the reader's next choice or replace the current screen.
export class LanguageSettings {
	readonly browser: Language;
	readonly #locale: string;
	readonly #read: ReadCatalog;
	#choice = $state<Choice>('auto');
	#language = $state<Language>('en');
	#text: Catalog;
	#pending = $state<Choice>();
	#failed = $state<Choice>();
	#generation = 0;

	private constructor(
		preferred: ReturnType<typeof browserLanguage>,
		read: ReadCatalog,
		language: Language,
		text: Catalog,
		failed: boolean
	) {
		this.browser = preferred.language;
		this.#locale = preferred.tag;
		this.#read = read;
		this.#language = language;
		this.#text = $state.raw(text);
		if (failed) {
			this.#choice = 'en';
			this.#failed = 'auto';
		}
	}

	static async open(
		preferences: readonly string[],
		read: ReadCatalog,
		initial: ReadCatalog = read
	) {
		const preferred = browserLanguage(preferences);
		try {
			const text = await initial(preferred.language);
			return new LanguageSettings(preferred, read, preferred.language, text, false);
		} catch (error) {
			if (preferred.language === 'en') throw error;
			return new LanguageSettings(preferred, read, 'en', await initial('en'), true);
		}
	}

	get language() {
		return this.#language;
	}
	get locale() {
		return this.#choice === 'auto' ? this.#locale : this.#language;
	}
	get text() {
		return this.#text;
	}
	get choice() {
		return this.#pending ?? this.#choice;
	}
	get failed() {
		return this.#failed;
	}
	get pending() {
		return this.#pending !== undefined;
	}

	count(
		forms: Parameters<typeof counted>[0],
		count: number,
		values?: Readonly<Record<string, string>>
	) {
		return counted(forms, count, this.locale, values);
	}

	async choose(choice: string) {
		if (choice !== 'auto' && !supported(choice)) return;
		const generation = ++this.#generation;
		const language = choice === 'auto' ? this.browser : choice;
		this.#pending = choice;
		this.#failed = undefined;
		try {
			const text = language === this.#language ? this.#text : await this.#read(language);
			if (generation !== this.#generation) return;
			this.#choice = choice;
			this.#language = language;
			this.#text = text;
		} catch {
			if (generation === this.#generation) this.#failed = choice;
		} finally {
			if (generation === this.#generation) this.#pending = undefined;
		}
	}
}

export const [useLanguage, provideLanguage] = createContext<LanguageSettings>();
