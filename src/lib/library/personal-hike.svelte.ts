import type { HikeLibrary, LibraryHike, Problem } from './hike-library.ts';

export class PersonalHike {
	#current = $state.raw<{ hike: LibraryHike; revision: string } | null>(null);
	#busy = $state(false);
	#problem = $state<Problem | null>(null);
	constructor(
		private readonly library: HikeLibrary,
		private readonly address: string
	) {}
	get hike() {
		return this.#current?.hike;
	}
	get version() {
		const row = this.#current;
		return row && { id: row.hike.id, revision: row.revision };
	}
	get problem() {
		return this.#problem;
	}
	get busy() {
		return this.#busy;
	}
	async open() {
		if (this.busy) return;
		this.#busy = true;
		const result = await this.library.open(this.address);
		this.#busy = false;
		if (result.ok) this.#current = result.value;
		this.#problem = result.ok ? null : result.problem;
	}
	async save(hike: LibraryHike) {
		if (this.busy || !this.#current || this.#current.hike.id !== hike.id) return false;
		this.#busy = true;
		const result = await this.library.save(hike, this.#current.revision);
		this.#busy = false;
		if (result.ok) this.#current = { hike, revision: result.value.revision };
		this.#problem = result.ok ? null : result.problem;
		return result.ok;
	}
}
