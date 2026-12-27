import type { FileSaver } from '#lib/general/file-saver.ts';
import { gpxFile } from '#lib/hikes/gpx/gpx-writer.ts';
import type { HikeLibrary, Problem, Version, Removed, LibraryHike } from './hike-library.ts';
import { gpxArchive } from './gpx-archive.ts';
import { recoveryCopyId } from './new-hike.ts';

// An undo belongs to the window. Navigating away cannot drop a batch while
// IndexedDB is committing, or replace it with a second deletion.
export class LibraryActions {
	#busy = $state(false);
	#removed = $state.raw<readonly Removed[]>([]);
	#problem = $state<Problem | null>(null);
	#recovery = $state(false);
	#notice = $state<'restored' | 'download' | 'deleted' | null>(null);
	#deadline = 0;
	#cancel: (() => void) | undefined;
	constructor(
		private readonly library: HikeLibrary,
		private readonly files: FileSaver,
		private readonly newId: () => string,
		private readonly now: () => number,
		private readonly schedule: (task: () => void, delay: number) => () => void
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
		if (result.ok) {
			this.#removed = result.value;
			this.#deadline = this.now() + 10000;
			this.#check(result.value);
		} else this.#problem = result.problem;
		return result.ok;
	}

	#check(batch: readonly Removed[]) {
		if (batch !== this.#removed || this.#recovery || !this.#deadline) return;
		const remaining = this.#deadline - this.now();
		if (remaining > 0) {
			this.#cancel = this.schedule(() => this.#check(batch), remaining);
			return;
		}
		this.#deadline = 0;
		this.#cancel = undefined;
		this.#removed = [];
		this.#notice = 'deleted';
	}

	async undo(copies = false) {
		if (this.busy || !this.removed) return;
		this.#cancel?.();
		this.#cancel = undefined;
		if (!this.recovery && this.now() >= this.#deadline) {
			this.#check(this.#removed);
			return;
		}
		this.#deadline = 0;
		this.#dismiss();
		this.#busy = true;
		const rows = copies
			? this.#removed.map(({ hike }) => ({
					hike: { ...hike, id: recoveryCopyId(hike.id, this.newId()) },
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

	async download(rows: readonly Version[], archiveName?: string) {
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
			if (rows.length > 1) {
				// Separate reads can miss a change to a hike already loaded.
				// Check the whole selection in one summary snapshot before saving.
				const latest = await this.library.list();
				if (!latest.ok) {
					this.#problem = latest.problem;
					return;
				}
				const revisions = Object.fromEntries(
					latest.value.map(({ id, revision }) => [id, revision])
				);
				if (rows.some(({ id, revision }) => revisions[id] !== revision)) {
					this.#problem = 'conflict';
					return;
				}
			}
			this.#save(hikes, archiveName);
		} finally {
			this.#busy = false;
		}
	}

	downloadRemoved(archiveName?: string) {
		this.#save(
			this.#removed.map((row) => row.hike),
			archiveName
		);
	}

	#save(hikes: readonly LibraryHike[], archiveName?: string) {
		try {
			const first = hikes[0];
			this.files.save(
				first && hikes.length === 1 ? gpxFile(first) : gpxArchive(hikes, archiveName)
			);
			this.#notice = 'download';
		} catch {
			this.#problem = 'unavailable';
		}
	}
}
