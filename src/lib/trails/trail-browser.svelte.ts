import type { MapArea } from '#lib/map/map-surface.ts';
import type { Answer, Search } from './trail-cell-library.ts';
import { sameArea, trailSearch } from './trail-search.ts';

type Read = (search: Search, signal: AbortSignal) => Promise<Answer>;

export class TrailBrowser {
	readonly #read: Read;
	#area = $state.raw<MapArea>();
	#moving = $state(false);
	#asked = $state.raw<MapArea>();
	#answer = $state.raw<Answer>();
	#request?: AbortController;

	constructor(read: Read) {
		this.#read = read;
	}

	get status() {
		return this.#answer?.status ?? 'looking';
	}

	get trails() {
		return this.#answer?.status === 'whole' || this.#answer?.status === 'partial'
			? this.#answer.trails
			: [];
	}

	get tooWide() {
		return this.#area !== undefined && trailSearch(this.#area) === null;
	}

	get moving() {
		return this.#moving;
	}

	get moved() {
		return (
			this.#area !== undefined && this.#asked !== undefined && !sameArea(this.#area, this.#asked)
		);
	}

	// Only the first usable view asks on its own. Later pans can
	// supersede a slow search only when the hiker asks again.
	settle(area: MapArea | undefined): void {
		this.#moving = area === undefined;
		if (!area) return;
		this.#area = area;
		if (!this.#asked) void this.search();
	}

	async search(): Promise<void> {
		const area = this.#area;
		if (!area || this.#moving) return;
		const search = trailSearch(area);
		if (!search) return;
		this.stop();
		this.#asked = area;
		this.#answer = undefined;
		const request = new AbortController();
		this.#request = request;
		try {
			const answer = await this.#read(search, request.signal);
			if (!request.signal.aborted) this.#answer = answer;
		} catch {
			if (!request.signal.aborted) this.#answer = { status: 'unavailable' };
		}
	}

	stop(): void {
		this.#request?.abort();
	}
}
