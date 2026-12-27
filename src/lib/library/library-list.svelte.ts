import type { HikeLibrary, Result, Summary } from './hike-library.ts';

/** Keep the last good list on a failed refresh. Only the latest request may replace it. */
export class LibraryList {
	#rows = $state.raw<readonly Summary[]>([]);
	#problem = $state<Extract<Result<never>, { ok: false }>['problem'] | null>(null);
	#request = 0;

	constructor(private readonly library: HikeLibrary) {}
	get rows() {
		return this.#rows;
	}
	get problem() {
		return this.#problem;
	}

	watch() {
		const stop = this.library.subscribe(() => {
			void this.refresh();
		});
		void this.refresh();
		return () => {
			++this.#request;
			stop();
		};
	}
	async refresh() {
		const request = ++this.#request;
		const result = await this.library.list();
		if (request !== this.#request) return;
		if (result.ok) this.#rows = result.value;
		this.#problem = result.ok ? null : result.problem;
	}
}
