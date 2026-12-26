import type { FileSaver } from '#lib/general/file-saver.ts';
import { gpxFile } from '#lib/hikes/gpx/gpx-writer.ts';
import type { HikeLibrary, Problem, Version, Removed, LibraryHike } from './hike-library.ts';
import { gpxArchive } from './gpx-archive.ts';

// An undo belongs to the window. Navigating away cannot drop a batch while
// IndexedDB is committing, or replace it with a second deletion.
export class LibraryActions {
	#busy = $state(false);
	#removed = $state.raw<readonly Removed[]>([]);
	#problem = $state<Problem | null>(null);
	#recovery = $state(false);
	#notice = $state<'restored' | 'download' | 'deleted' | null>(null);
	constructor(
		private readonly library: HikeLibrary,
		private readonly files: FileSaver,
		private readonly newId: () => string
	) {}
	get busy() {
		return this.#busy;
	}
	get removed() {
		return this.#removed.length;
	}
	get problem() {
		return this.#problem;
	}
	get recovery() {
		return this.#recovery;
	}
	get notice() {
		return this.#notice;
	}
	get canDelete() {
		return !this.busy && !this.removed;
	}

	#dismiss() {
		this.#problem = null;
		this.#notice = null;
	}

	async remove(rows: readonly Version[]) {
		if (!this.canDelete || !rows.length) return false;
		this.#dismiss();
		this.#busy = true;
		const result = await this.library.removeMany(rows);
		this.#busy = false;
		if (result.ok) this.#removed = result.value;
		else this.#problem = result.problem;
		return result.ok;
	}

	expire() {
		if (this.busy || this.recovery) return;
		this.#removed = [];
		this.#notice = 'deleted';
	}

	async undo(copies = false) {
		if (this.busy || !this.removed) return;
		this.#dismiss();
		this.#busy = true;
		const rows = copies
			? this.#removed.map(({ hike }) => ({
					hike: { ...hike, id: this.newId() },
					address: this.newId()
				}))
			: this.#removed;
		const result = await this.library.restore(rows);
		this.#busy = false;
		this.#recovery = !result.ok;
		if (result.ok) {
			this.#removed = [];
			this.#notice = 'restored';
		} else this.#problem = result.problem;
	}

	async download(rows: readonly Version[]) {
		if (this.busy || !rows.length) return;
		this.#dismiss();
		this.#busy = true;
		try {
			const hikes: LibraryHike[] = [];
			for (const { id, revision } of rows) {
				const result = await this.library.load(id);
				if (!result.ok || result.value.revision !== revision) {
					this.#problem = result.ok ? 'conflict' : result.problem;
					return;
				}
				hikes.push(result.value.hike);
			}
			this.#save(hikes);
		} finally {
			this.#busy = false;
		}
	}

	downloadRemoved() {
		this.#save(this.#removed.map((row) => row.hike));
	}

	#save(hikes: readonly LibraryHike[]) {
		try {
			const first = hikes[0];
			this.files.save(first && hikes.length === 1 ? gpxFile(first) : gpxArchive(hikes));
			this.#notice = 'download';
		} catch {
			this.#problem = 'unavailable';
		}
	}
}
