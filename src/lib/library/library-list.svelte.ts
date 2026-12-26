import { SvelteMap } from 'svelte/reactivity';
import type { Order } from './hike-order.ts';
import type { HikeLibrary, Problem, Summary } from './hike-library.ts';

/** Keep the last good list on a failed refresh. Only the latest request may replace it. */
export class LibraryList {
	#rows = $state.raw<readonly Summary[]>([]);
	#problem = $state<Problem | null>(null);
	#request = 0;
	#query = $state('');
	#order = $state<Order>('newest');
	readonly #selected = new SvelteMap<string, string>();
	get selected(): ReadonlyMap<string, string> {
		return this.#selected;
	}
	toggle(address: string, revision: string) {
		if (this.#selected.get(address) === revision) this.#selected.delete(address);
		else this.#selected.set(address, revision);
	}
	// The list stops watching while a detail is open. Do not offer a
	// deleted hike again while the returning list reads its first update.
	forget(address: string) {
		this.#selected.delete(address);
		this.#rows = this.#rows.filter((row) => row.address !== address);
	}
	clearSelection() {
		this.#selected.clear();
	}

	get query() {
		return this.#query;
	}
	filter(text: string) {
		this.#query = text;
		this.clearSelection();
	}
	get order() {
		return this.#order;
	}
	sort(order: Order) {
		this.#order = order;
	}

	#ready = $state(false);
	get ready() {
		return this.#ready;
	}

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
		this.#ready = true;
		// A fresh read on Back returns clones. Replacing an unchanged list
		// restarts both progressive rendering and map drawing during focus restoration.
		if (result.ok && !sameSnapshot(this.#rows, result.value)) this.#rows = result.value;
		this.#problem = result.ok ? null : result.problem;
	}
}

function sameSnapshot(current: readonly Summary[], next: readonly Summary[]) {
	return (
		current.length === next.length &&
		current.every((row, index) => {
			const other = next[index];
			return (
				row.id === other?.id && row.address === other.address && row.revision === other.revision
			);
		})
	);
}
