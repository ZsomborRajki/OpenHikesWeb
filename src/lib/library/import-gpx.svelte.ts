import type { Catalog } from '#lib/general/catalog.ts';
import type { Refusal, Imported } from './import-file.ts';
interface Selection {
	files: File[];
	refused: (string | null)[];
}
interface Services {
	drop: (data: DataTransfer, signal: AbortSignal) => Promise<Selection>;
	open: (
		signal: AbortSignal,
		text: Catalog
	) => { read: (file: File) => Promise<Imported>; close: () => void };
}
export class ImportGpx {
	#active = $state<AbortController | null>(null);
	#done = $state(0);
	#total = $state(0);
	#added = $state(0);
	#stopped = $state(false);
	#refused = $state.raw<Refusal[] | null>(null);
	constructor(private readonly services: Services) {}
	get busy() {
		return this.#active !== null;
	}
	get stopping() {
		return this.#active?.signal.aborted === true;
	}
	get stopped() {
		return this.#stopped;
	}
	get done() {
		return this.#done;
	}
	get total() {
		return this.#total;
	}
	get added() {
		return this.#added;
	}
	get refused() {
		return this.#refused;
	}
	stop() {
		this.#active?.abort();
	}

	async start(input: File[] | DataTransfer, text: Catalog) {
		if (this.busy) return;
		const controller = new AbortController();
		this.#active = controller;
		this.#done = 0;
		this.#added = 0;
		this.#total = 0;
		this.#stopped = false;
		this.#refused = null;
		const failures: Refusal[] = [];
		let worker: ReturnType<Services['open']> | undefined;
		try {
			const { files, refused } = Array.isArray(input)
				? { files: input, refused: [] }
				: await this.services.drop(input, controller.signal);
			for (const name of refused) failures.push({ name, problem: 'file' });
			this.#total = files.length;
			for (const file of files) {
				if (controller.signal.aborted) break;
				try {
					worker ??= this.services.open(controller.signal, text);
					const result = await worker.read(file);
					this.#added += result.added;
					for (const failure of result.refused) failures.push(failure);
				} catch {
					failures.push({ name: file.name, problem: 'file' });
				}
				if (!this.stopping) this.#done++;
			}
		} catch {
			failures.push({ problem: 'file' });
		} finally {
			worker?.close();
			this.#stopped = controller.signal.aborted;
			this.#refused = failures;
			this.#active = null;
		}
	}
}
