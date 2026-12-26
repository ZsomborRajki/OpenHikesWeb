import type { LibraryHike, Version } from './hike-library.ts';

interface Info {
	bytes: number;
	stamp: string | null;
	total: number;
}
export interface Maps {
	status: (version: Version) => Promise<Info>;
	change: (
		version: Version,
		stamp: string | null,
		hike: LibraryHike | null,
		signal: AbortSignal,
		report: (done: number, total: number) => void
	) => Promise<void>;
	watch: (refresh: () => void) => () => void;
}
type Problem =
	| 'mapFull'
	| 'mapTooLarge'
	| 'mapConflict'
	| 'mapOfflineUnavailable'
	| 'mapChangeFailed'
	| 'mapCheckFailed';

function explain(error: unknown): Problem {
	if (error instanceof Error) {
		if (error.name === 'QuotaExceededError' || error.message === 'full') return 'mapFull';
		if (error.message === 'size') return 'mapTooLarge';
		if (error.message === 'conflict') return 'mapConflict';
		if (error.message === 'worker') return 'mapOfflineUnavailable';
	}
	return 'mapChangeFailed';
}

type Notice = 'mapRemoved' | 'mapSaved' | 'mapCanceled' | 'mapConflict';

export class OfflineMapState {
	#info = $state.raw<Info>();
	#problem = $state<Problem>();
	#notice = $state<Notice>();
	#progress = $state.raw<{ done: number; total: number }>();
	#running = $state.raw<AbortController>();
	#removing = $state(false);
	#request = 0;
	#pendingConflict = false;

	constructor(
		private readonly maps: Maps,
		private readonly version: Version
	) {}
	get info() {
		return this.#info;
	}
	get problem() {
		return this.#problem;
	}
	get notice() {
		return this.#notice;
	}
	get progress() {
		return this.#progress;
	}
	get running() {
		return !!this.#running;
	}
	get removing() {
		return this.#removing;
	}
	cancel() {
		this.#running?.abort();
	}
	close() {
		this.#request++;
		this.cancel();
		this.#running = undefined;
	}

	async refresh() {
		const ticket = ++this.#request;
		try {
			const result = await this.maps.status(this.version);
			if (ticket !== this.#request) return;
			this.#info = result;
			if (this.#problem === 'mapCheckFailed') this.#problem = undefined;
			if (this.#notice === 'mapConflict') this.#notice = undefined;
			// A current hike means only its map was replaced. The latest
			// check owns this answer, even if a watch overtook the final check.
			if (this.#pendingConflict) this.#problem = 'mapConflict';
		} catch (error) {
			if (ticket !== this.#request) return;
			this.#info = undefined;
			this.cancel();
			// Changing the hike invalidates its map too. Keep this notice
			// quiet so it cannot interrupt a stale edit’s own alert.
			const changed = explain(error) === 'mapConflict';
			this.#notice = changed ? 'mapConflict' : undefined;
			this.#problem = changed ? undefined : 'mapCheckFailed';
		}
		this.#pendingConflict = false;
	}

	async change(hike: LibraryHike | null) {
		const info = this.#info;
		if (!info || this.#running) return;
		const controller = new AbortController();
		this.#running = controller;
		this.#removing = hike === null;
		this.#pendingConflict = false;
		this.#problem = undefined;
		this.#notice = undefined;
		this.#progress = undefined;
		try {
			await this.maps.change(this.version, info.stamp, hike, controller.signal, (done, total) => {
				if (this.#running === controller) this.#progress = { done, total };
			});
			if (this.#running === controller && this.#info)
				this.#notice = hike ? 'mapSaved' : 'mapRemoved';
		} catch (error) {
			if (this.#running !== controller) return;
			if (controller.signal.aborted) {
				// Keep cancellation visible on recovery. A failed recheck replaces it.
				this.#notice = 'mapCanceled';
			} else {
				const cause = explain(error);
				if (cause === 'mapConflict') this.#pendingConflict = true;
				else this.#problem = cause;
			}
		}
		if (this.#running !== controller) return;
		await this.refresh();
		this.#running = undefined;
	}
}
