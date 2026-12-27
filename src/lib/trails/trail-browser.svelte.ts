import { Nearby, type Publications } from './published/nearby.svelte.ts';
import type { MapArea } from '#lib/map/map-surface.ts';
import type { Answer, Search } from './trail-cell-library.ts';
import { ALL_TRAILS, trailPage, type TrailFilters } from './trail-filters.ts';
import { searchArea, searchFragment, withinMap } from './trail-search-link.ts';
import { sameArea, trailSearch } from './trail-search.ts';

type Read = (search: Search, signal: AbortSignal) => Promise<Answer>;

export class TrailBrowser {
	readonly #read: Read;
	#area = $state.raw<MapArea>();
	#moving = $state(false);
	#asked = $state.raw<MapArea>();
	#rectangle = $state.raw<MapArea>();
	#answer = $state.raw<Answer>();
	#filters = $state.raw(ALL_TRAILS);
	#request?: AbortController;
	readonly #query = $derived(this.#rectangle && trailSearch(this.#rectangle));
	readonly #page = $derived(
		this.#query && this.#answer && this.#answer.status !== 'unavailable'
			? trailPage(
					this.#answer.trails,
					this.#query.center,
					this.#filters,
					this.#query.limit - (this.nearby?.rows.length ?? 0)
				)
			: null
	);

	get nearby() {
		return this.#nearby;
	}
	readonly #nearby: Nearby | undefined;
	watchPublished() {
		return this.nearby?.watch(this.#query, this.#filters);
	}
	constructor(read: Read, reader?: Publications) {
		this.#nearby = reader ? new Nearby(reader) : undefined;
		this.#read = read;
	}

	get status() {
		return this.#answer?.status ?? 'looking';
	}

	get trails() {
		return this.#page?.trails ?? [];
	}
	get count() {
		return this.#page?.count ?? 0;
	}
	get hasTrails() {
		return this.#answer && this.#answer.status !== 'unavailable' && this.#answer.trails.length > 0;
	}

	get filters() {
		return this.#filters;
	}
	choose(filters: TrailFilters): void {
		this.#filters = filters;
	}
	get fragment() {
		return this.#rectangle ? searchFragment(this.#rectangle, this.#filters) : '';
	}

	get tooWide() {
		if (!this.#area) return false;
		const area = searchArea(this.#area);
		return !withinMap(area) || !trailSearch(area);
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

	// A camera without a search starts a fresh list at the next settle,
	// even when pasted over a filtered list in the same tab.
	begin(): void {
		this.stop();
		this.#asked = undefined;
		this.#rectangle = undefined;
		this.#answer = undefined;
		this.choose(ALL_TRAILS);
	}

	// A bare URL carries no rectangle to recover when Back returns to it.
	// Keep only that one opening answer and cancel unfinished work on departure.
	remember(): () => void {
		const asked = this.#asked;
		const rectangle = this.#rectangle;
		const answer = this.#answer;
		return () => {
			this.stop();
			this.#asked = asked;
			this.#rectangle = rectangle;
			this.#answer = answer;
			this.choose(ALL_TRAILS);
			if (rectangle && !answer) void this.retry();
		};
	}

	// Derived results belong to the screen that created them. On return,
	// reuse only the search state and its completed tile answer.
	resume(previous: TrailBrowser): void {
		this.#area = previous.#area;
		this.#moving = previous.#moving;
		this.#asked = previous.#asked;
		this.#rectangle = previous.#rectangle;
		this.#answer = previous.#answer;
		this.choose(previous.#filters);
		if (!this.#answer) void this.retry();
	}

	restore(area: MapArea, filters: TrailFilters): void {
		this.choose(filters);
		if (this.#rectangle && sameArea(area, this.#rectangle)) {
			// The same squares support a different center for ordering.
			this.#rectangle = area;
			return;
		}
		this.#asked = area;
		this.#rectangle = area;
		void this.retry();
	}

	async search(): Promise<void> {
		const area = this.#area;
		if (!area || this.#moving || this.tooWide) return;
		this.#asked = area;
		this.#rectangle = searchArea(area);
		await this.retry();
	}

	async retry(): Promise<void> {
		const search = this.#query;
		if (!search) return;
		this.stop();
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
