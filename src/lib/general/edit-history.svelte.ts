// The current value belongs to the screen's model. Only a deliberate change
// records its predecessor, so background work can finish without spending an
// Undo or taking away Redo. Raw entries preserve the identity of shared data.

interface Entry<T> {
	readonly value: T;
	readonly next: Entry<T> | null;
}

export class EditHistory<T> {
	#past = $state.raw<Entry<T> | null>(null);
	#future = $state.raw<Entry<T> | null>(null);

	/** An opaque identity shared across background updates to the same edit. */
	get position(): object {
		return this.#past ?? this;
	}

	get canUndo(): boolean {
		return this.#past !== null;
	}

	get canRedo(): boolean {
		return this.#future !== null;
	}

	record(before: T): void {
		this.#past = { value: before, next: this.#past };
		this.#future = null;
	}

	/** A link may itself carry earlier steps, read only once the local history runs out. */
	undo(current: T, earlier?: () => T | null): T | null {
		const previous = this.#past;
		const value = previous === null ? (earlier?.() ?? null) : previous.value;
		if (value === null) return null;
		this.#past = previous?.next ?? null;
		this.#future = { value: current, next: this.#future };
		return value;
	}

	redo(current: T): T | null {
		const next = this.#future;
		if (next === null) return null;
		this.#future = next.next;
		this.#past = { value: current, next: this.#past };
		return next.value;
	}
}
