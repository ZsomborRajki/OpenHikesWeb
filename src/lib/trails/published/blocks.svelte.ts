import { author, type Author } from './publication.ts';

interface Storage {
	read(): unknown[];
	write(id: string, value: string | null): void;
	watch(reload: () => void): () => void;
}

// A shallow address change keeps the watcher for the current preview.
export function watchBlocks(current: () => Blocks | undefined) {
	const blocks = $derived(current());
	$effect(() => blocks?.watch());
}

// A separate key per author keeps two tabs blocking different people from
// overwriting each other. A failed write still hides the author in this tab.
export class Blocks {
	readonly #storage: Storage;
	#saved = $state.raw<Author[]>([]);
	#temporary = $state.raw<Author[]>([]);
	#unreadable = $state(false);
	#failed = $state(false);
	constructor(storage: Storage) {
		this.#storage = storage;
		this.reload();
	}
	watch() {
		this.reload();
		return this.#storage.watch(() => this.reload());
	}
	reload() {
		try {
			this.#saved = this.#storage.read().map((value) => author.parse(value));
			this.#unreadable = false;
		} catch {
			this.#unreadable = true;
		}
	}
	get unreadable() {
		return this.#unreadable;
	}
	get failed() {
		return this.#failed;
	}
	get people() {
		return [
			...this.#saved,
			...this.#temporary.filter(
				(value) => !this.#saved.some((person) => person.authorID === value.authorID)
			)
		];
	}
	allows(person: Author) {
		return !this.unreadable && !this.people.some((p) => p.authorID === person.authorID);
	}
	change(person: Author, blocked: boolean) {
		const value = author.parse(person);
		const rest = this.#temporary.filter((p) => p.authorID !== value.authorID);
		try {
			this.#storage.write(value.authorID, blocked ? JSON.stringify(value) : null);
			this.#temporary = rest;
			this.#failed = false;
		} catch {
			this.#temporary = blocked ? [...rest, value] : rest;
			this.#failed = true;
		}
		this.reload();
	}
}
