import { createContext } from 'svelte';
import { Measurements } from './formatting.ts';
import { regionalUnits, type Road, type Temperature } from './units.ts';

// Owned by the root layout. Navigation keeps the choice, reload reads
// the browser again, and a shared address never carries a preference.
export class UnitSettings {
	readonly defaults;
	readonly #locale: () => string;
	readonly #calendar: string;
	get locale() {
		return this.#locale();
	}
	// A translation changes month names, never which walks belong to the same month.
	get calendarLocale() {
		return new Intl.Locale(this.locale, { calendar: this.#calendar }).toString();
	}
	#distance = $state<Road | 'auto'>('auto');
	#temperature = $state<Temperature | 'auto'>('auto');

	constructor(language: string, locale = () => language) {
		this.#locale = locale;
		this.#calendar = new Intl.DateTimeFormat(language).resolvedOptions().calendar;
		this.defaults = regionalUnits(language);
	}

	get distance() {
		return this.#distance;
	}
	get temperature() {
		return this.#temperature;
	}

	readonly #format = $derived.by(
		() =>
			new Measurements(
				this.locale,
				this.#distance === 'auto' ? this.defaults.road : this.#distance,
				this.#temperature === 'auto' ? this.defaults.temperature : this.#temperature
			)
	);
	get format() {
		return this.#format;
	}

	chooseDistance(choice: string) {
		if (choice === 'auto' || choice === 'us' || choice === 'uk' || choice === 'metric')
			this.#distance = choice;
	}
	chooseTemperature(choice: string) {
		if (choice === 'auto' || choice === 'fahrenheit' || choice === 'celsius')
			this.#temperature = choice;
	}
}

export const [useUnits, provideUnits] = createContext<UnitSettings>();
