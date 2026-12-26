//
// The trail being drawn on the web, and everything that answers for it: the
// iOS app's `TrailDraftController` and `TrailDraftElevation` in one model
// (TrailDraftController.swift:600-1036, TrailDraftElevation.swift).
//
// Every edit to the line ends the same way. The legs it made are marked as
// waiting and asked of the router one at a time, oldest first: a hiker who
// puts down twenty stops asks nineteen questions, not twenty at once, and
// most are answered from squares the leg before already read. A question no
// longer wanted, about a leg an edit took away, is given up on. An answer
// lands only on a leg that is still there, with the same ends, still waiting:
// a hiker who adds three stops while a leg is out still gets its answer.
//
// The climb is a question too, and it waits for the drawing to settle: two
// seconds of nothing happening, on the scheduler it was handed. Every change
// to the line takes the figure away at once and gives up on the question
// out, so the climb shown is the climb of the line shown, or nothing. A line
// with a leg still waiting is not measured: its straight placeholder is not
// the line that will be kept. The stops' own heights are read in the same
// question, whatever the legs are doing.
//
// Until the climb is known, the walking time is the flat pace, 4 km an hour;
// then it is DIN 33466, which never makes a line quicker; and never under a
// minute, as the app's time for a route still to walk is never "0 min"
// (HikeFormat.travelTime). The colors the line
// is drawn in come from what is here already (`trail-shading.ts`): the
// heights read for the climb, and the trail graph the router holds, measured
// once no leg is waiting, and only when the line is colored by difficulty.
//
// A stop nothing has named is named after the way under it, from the
// regions the router holds already, after every edit to the line and again
// when a leg lands, as the app names one (TrailDraftController.swift:705-713):
// with Follow Paths off too, wherever a leg routed before read the ground.
//
// The address keeps the drawing through a reload (`fragment`, `openLink`).
// A drawing holds no more stops than its link can (`MAXIMUM_STOPS`).
// Download makes it a GPX file, the one way a trail made here reaches the
// app.
//

import { SvelteMap } from 'svelte/reactivity';
import { boundedTitle } from '#lib/general/bounded-text.ts';
import { EditHistory } from '#lib/general/edit-history.svelte.ts';
import type { TextFile } from '#lib/general/file-saver.ts';
import { formatDateTime } from '#lib/general/formatting.ts';
import type { Coordinate } from '#lib/general/geodesy.ts';
import type { HeightReader } from '#lib/elevation/elevation-loader.ts';
import {
	climbOf,
	heightsAlong,
	lineHeights,
	sampleIndexes,
	type Climb,
	type LineHeights
} from '#lib/elevation/line-elevation.ts';
import { IOS_WAYPOINTS } from '#lib/hikes/gpx/gpx-reader.ts';
import type { SharedPlace } from '#lib/hikes/share-document.ts';
import { samePosition } from '#lib/places/place-search.ts';
import {
	namedStop,
	stopWaypoints,
	withPlaces,
	type StopChoice,
	type ReadStopPlaces
} from './stop-places.ts';
import { gpxFile } from '#lib/hikes/gpx/gpx-writer.ts';
import { routeProfile, type RouteProfile } from '#lib/hikes/route-profile.ts';
import type { RouteColoring } from '#lib/hikes/route-shading.ts';
import type { RoutePoint } from '#lib/hikes/route.ts';
import type { ShadedRun } from '#lib/hikes/shaded-run.ts';
import { walkingTimeSeconds } from '#lib/hikes/walking-time.ts';
import type { TrailAnalysis } from '#lib/routing/trail-breakdown.ts';
import {
	legKey,
	type LegRoute,
	type TrailLegEnds,
	type TrailLegRouting
} from '#lib/routing/trail-leg-router.ts';
import { draftFragment, readDraftFragment, type DraftLinkProblem } from './draft-link.ts';
import { placementOf, placingStop, type StopPlacement } from './stop-placement.ts';
import { measuredTrail, trailShades } from './trail-shading.ts';
import {
	abandoningRouting,
	applyingRoute,
	beginningRouting,
	canBeSaved,
	choosingAlternative,
	describingStop,
	distancesAlongLine,
	draftOf,
	EMPTY_DRAFT,
	hasRetryableLegs,
	isRouting,
	isWaiting,
	legsAwaitingRoutes,
	lineMeters,
	movingStop,
	removingStop,
	reorderingStop,
	restoringRoutes,
	routeCoordinates,
	settingFollowsPaths,
	settingReturnsToStart,
	slotsOf,
	stopAt,
	stoppingRouting,
	type StopSlot,
	type TrailDraft,
	type TrailStop
} from './trail-draft.ts';

/** Runs `task` once, `delayMilliseconds` from now, unless the answer is called first. */
export type Schedule = (task: () => void, delayMilliseconds: number) => () => void;

/** What a maker is handed: everything it asks, and everything ambient. */
export interface TrailMakerParts {
	readonly router: TrailLegRouting;
	readonly readStops?: ReadStopPlaces;
	readonly heights: HeightReader;
	readonly schedule: Schedule;
	readonly now: () => Date;
	/** A new stop's id, unique in the drawing. */
	readonly newId: () => string;
	/** The reader's, unless a suite pins them. */
	readonly locale?: string;
	readonly timeZone?: string;
}

/** The figures of the line drawn. */
export interface TrailFigures {
	readonly distanceMeters: number;
	/** What the line climbs, or `null` until it is measured, and where it cannot be. */
	readonly climb: Climb | null;
	/** DIN 33466 once the climb is known, the flat pace of 4 km an hour until then. */
	readonly walkingSeconds: number;
}

export type LinkOutcome =
	{ readonly ok: true } | { readonly ok: false; readonly problem: DraftLinkProblem };

export type DownloadOutcome =
	| { readonly ok: true; readonly file: TextFile }
	| { readonly ok: false; readonly problem: 'tooFewStops' | 'tooManyPlaces' };

/** How long the drawing stands still before its climb is asked (TrailDraftElevation.swift:114). */
const QUIET_MILLISECONDS = 2000;
/** The least time a line takes: a leg too short to time still takes a minute (WidgetFormat.timeLeft). */
const SHORTEST_WALK_SECONDS = 60;

export class TrailMaker {
	readonly #parts: TrailMakerParts;
	#history = $state.raw(new EditHistory<TrailDraft>());
	readonly #answers = new SvelteMap<string, LegRoute>();
	#draft = $state.raw<TrailDraft>(EMPTY_DRAFT);
	#samples = $state.raw<LineHeights | null>(null);
	#isMeasuring = $state(false);
	/** Whether the wait before the climb is asked is running. */
	#isWaiting = $state(false);

	#recovery = $state<'ready' | 'pending' | 'partial'>('ready');
	#opened: readonly TrailStop[] = [];
	get recovery() {
		return this.#draft.stops.some(
			(stop) =>
				!this.#places.has(stop.id) &&
				this.#opened.some((original) => original.id === stop.id && samePosition(original, stop))
		)
			? this.#recovery
			: 'ready';
	}
	#lookup: AbortController | undefined;
	#places = $state.raw<ReadonlyMap<string, StopChoice>>(new SvelteMap());
	readonly #shown = $derived(withPlaces(this.#draft, this.#places));
	readonly #waypoints = $derived(stopWaypoints(this.#shown.stops));
	readonly #slots = $derived(slotsOf(this.#draft));
	readonly #distances = $derived(distancesAlongLine(this.#draft));
	readonly #route = $derived(routeCoordinates(this.#draft));
	readonly #heighted = $derived(heighted(this.#route, this.#samples));
	readonly #climb = $derived(this.#samples === null ? null : climbOf(this.#samples));
	readonly #profile = $derived(this.#samples === null ? null : routeProfile(this.#heighted));
	readonly #fragment = $derived(draftFragment(this.#draft));
	/** What OpenStreetMap says of the line, from the regions held: read only when asked for. */
	readonly #trail = $derived.by(() => this.#measureTrail());

	/** The legs still to ask about, oldest first, and the one out. */
	#queue: TrailLegEnds[] = [];
	#asking: { readonly key: string; readonly controller: AbortController } | null = null;
	/** Calls off the wait before the climb is asked; every change to the line starts it again. */
	#cancelQuiet: (() => void) | null = null;
	#measurement: AbortController | null = null;

	constructor(parts: TrailMakerParts) {
		this.#parts = parts;
	}

	/** The whole drawing, for whatever reads it: `trail-draft.ts` and `stop-placement.ts` read it further. */
	get draft(): TrailDraft {
		return this.#shown;
	}

	/** The route list's rows. */
	get slots(): readonly StopSlot[] {
		return this.#slots;
	}

	/** How far along the line each stop is. */
	get distancesAlongLine(): readonly number[] {
		return this.#distances;
	}

	/** The whole line, legs end to end. */
	get routeCoordinates(): readonly Coordinate[] {
		return this.#route;
	}

	get figures(): TrailFigures {
		const distanceMeters = lineMeters(this.#draft);
		const climb = this.#climb;
		const walking = walkingTimeSeconds(distanceMeters, climb?.ascentMeters, climb?.descentMeters);
		return { distanceMeters, climb, walkingSeconds: Math.max(walking, SHORTEST_WALK_SECONDS) };
	}

	/** Whether the climb's one question is out. */
	get isMeasuring(): boolean {
		return this.#isMeasuring;
	}

	/** The line's heights along it, for the elevation chart, or `null` until they are known. */
	get profile(): RouteProfile | null {
		return this.#profile;
	}

	/** The address's fragment for the drawing, without its "#": empty for an empty drawing. */
	get fragment(): string {
		return this.#fragment;
	}

	/**
	 * Whether the line's heights are on their way: it has two stops at least,
	 * none measured yet, and a leg being routed, the drawing settling, or the
	 * question out.
	 */
	get awaitsHeights(): boolean {
		return (
			canBeSaved(this.#draft) &&
			this.#samples === null &&
			(this.#isWaiting || this.#isMeasuring || isRouting(this.#draft))
		);
	}

	/** The stretches the line is drawn in by `coloring`, for the map and the chart alike. */
	shadesFor(coloring: RouteColoring): ShadedRun[] {
		const trail = coloring === 'difficulty' ? this.#trail : null;
		return trailShades(this.#heighted, this.#draft.legs, coloring, trail);
	}

	get dragOrigin(): object {
		return this.#history.position;
	}

	get canUndo(): boolean {
		return this.#history.canUndo;
	}

	get canRedo(): boolean {
		return this.#history.canRedo;
	}

	undo(): void {
		this.#restore(this.#history.undo(this.#draft));
	}

	redo(): void {
		this.#restore(this.#history.redo(this.#draft));
	}

	/** Reuse answers that came in after this draft was saved. Any question
	 * still out for a shared leg stays out, and a cancelled one starts again. */
	#restore(saved: TrailDraft | null): void {
		if (saved === null) return;
		this.#draft = this.#namingUnnamed(restoringRoutes(saved, this.#answers, this.#draft));
		this.#resolveLegs(false);
		this.#lineDidChange();
	}

	// MARK: Editing

	/**
	 * Puts a stop down at `at`: in an open field, into the leg the pointer was
	 * on (`onLeg`), or at the end — see `stop-placement.ts`.
	 */
	addStop(at: Coordinate, onLeg?: number): void {
		this.chooseStop(at, placementOf(this.#draft, onLeg));
	}
	chooseStop(at: StopChoice, placement: StopPlacement): void {
		const stop = namedStop(stopAt(this.#parts.newId(), at), at);
		this.#editLine((draft) => placingStop(draft, stop, placement));
	}

	/** Moves the stop at `index` to `to`: what a drag lets go at. Its name and height go. */
	moveStop(index: number, to: Coordinate): void {
		this.#editLine((draft) => movingStop(draft, index, to));
	}

	removeStop(index: number): void {
		this.#editLine((draft) => removingStop(draft, index));
	}

	/** Moves the stop at `index` one row up the list, or down it. */
	reorderStop(index: number, by: -1 | 1): void {
		this.#editLine((draft) => reorderingStop(draft, index, by));
	}

	/** Back to Start: closes the route into a loop, or opens it again. */
	setReturnsToStart(returns: boolean): void {
		this.#editLine((draft) => settingReturnsToStart(draft, returns));
	}

	/**
	 * Follow Paths. Off straightens every leg and asks nothing; on asks again,
	 * and the router answers what it answered before from memory.
	 */
	setFollowsPaths(follows: boolean): void {
		if (follows === this.#draft.followsPaths) return;
		this.#history.record(this.#draft);
		this.#cancelRouting();
		this.#draft = this.#namingUnnamed(settingFollowsPaths(this.#draft, follows));
		this.#resolveLegs(false);
		this.#lineDidChange();
	}

	/** Draws alternative `alternative` of the leg at `legIndex`: a click on a gray way. */
	chooseAlternative(legIndex: number, alternative: number): void {
		const next = choosingAlternative(this.#draft, legIndex, alternative);
		if (next === this.#draft) return;
		this.#history.record(this.#draft);
		this.#draft = next;
		this.#lineDidChange();
	}

	/**
	 * Try Again: asks again about the legs a region could not be read for,
	 * and asks the server again for those regions however lately they failed.
	 * Their straight lines' climb goes with them, as for any change to the line.
	 */
	retryRefusedLegs(): void {
		if (!hasRetryableLegs(this.#draft)) return;
		this.#parts.router.forgetFailures();
		this.#resolveLegs(true);
		this.#lineDidChange();
	}

	/**
	 * Draws what the address's fragment holds, in place of whatever was
	 * drawn. A fragment that cannot be read leaves an empty drawing, and says why.
	 */
	openLink(fragment: string): LinkOutcome {
		this.#lookup?.abort();
		this.#places = new SvelteMap();
		const read = readDraftFragment(fragment);
		this.#history = new EditHistory();
		this.#answers.clear();
		this.#cancelRouting();
		this.#draft = read.ok
			? this.#namingUnnamed(
					draftOf(
						read.link.stops.map((at) => stopAt(this.#parts.newId(), at)),
						read.link
					)
				)
			: EMPTY_DRAFT;
		this.#resolveLegs(false);
		this.#lineDidChange();
		this.#opened = this.#draft.stops;
		this.#recovery = 'ready';
		if (this.#parts.readStops && this.#draft.stops.length)
			void this.#recover(this.#draft.stops, this.#parts.readStops);
		return read.ok ? { ok: true } : { ok: false, problem: read.problem };
	}

	/** Throws the drawing away. Follow Paths stays as it was. */
	clear(): void {
		if (this.#draft.stops.length === 0) return;
		this.#history.record(this.#draft);
		this.#cancelRouting();
		this.#forget();
		this.#draft = { ...EMPTY_DRAFT, followsPaths: this.#draft.followsPaths };
	}

	async #recover(stops: readonly TrailStop[], read: ReadStopPlaces) {
		const request = new AbortController();
		this.#lookup = request;
		this.#recovery = 'pending';
		try {
			const { places: found, partial } = await read(stops, request.signal);
			if (request.signal.aborted) return;
			const places = new SvelteMap<string, StopChoice>();
			for (const stop of stops) {
				const place = found.find((p) => samePosition(p, stop));
				if (place)
					places.set(stop.id, {
						latitude: stop.latitude,
						longitude: stop.longitude,
						name: place.name ?? '',
						symbol: place.symbol ?? 'place'
					});
			}
			this.#places = places;
			this.#recovery = partial ? 'partial' : 'ready';
		} catch {
			if (!request.signal.aborted) this.#recovery = 'partial';
			// Names are optional. The path under a stop may still name it.
		}
	}
	close(): void {
		this.#lookup?.abort();
		this.#history = new EditHistory();
		this.#answers.clear();
		this.#cancelRouting();
		this.#forget();
	}

	// MARK: Saving
	get measuredRoute() {
		return this.#heighted;
	}
	get analysis() {
		return this.#trail;
	}
	get waypoints() {
		return this.#waypoints;
	}

	/** What the file is called when the hiker names it nothing: "Trail, Dec 3, 2026, 4:05 PM". */
	defaultTitle(): string {
		const { now, locale, timeZone } = this.#parts;
		return boundedTitle(`Trail, ${formatDateTime(now(), locale, timeZone)}`) ?? 'Trail';
	}

	/**
	 * The drawing as a GPX file named `title`, or the default title for none:
	 * the line as drawn, a leg still waiting as its straight line, with
	 * heights where the line has been measured.
	 */
	download(title?: string, additional: readonly SharedPlace[] = []): DownloadOutcome {
		const places = [...this.#waypoints, ...additional];
		if (additional.length && places.length > IOS_WAYPOINTS)
			return { ok: false, problem: 'tooManyPlaces' };
		if (this.#draft.stops.length < 2) return { ok: false, problem: 'tooFewStops' };
		const name = boundedTitle(title) ?? this.defaultTitle();
		return {
			ok: true,
			file: gpxFile({ title: name, notes: null, route: this.#heighted, places })
		};
	}

	// MARK: Asking the router

	/** One edit to the stops and, if it changed them, its legs asked about and its climb forgotten. */
	#editLine(change: (draft: TrailDraft) => TrailDraft): void {
		const next = change(this.#draft);
		if (next === this.#draft) return;
		this.#history.record(this.#draft);
		this.#draft = this.#namingUnnamed(next);
		this.#resolveLegs(false);
		this.#lineDidChange();
	}

	/**
	 * Marks the legs that want an answer as waiting, queues those not already
	 * asked about, and asks the next in line: an edit that called off the
	 * question out may have queued nothing, and the leg behind it still waits.
	 */
	#resolveLegs(retryingRefusals: boolean): void {
		const pending = legsAwaitingRoutes(this.#draft, retryingRefusals);
		if (pending.length > 0) this.#draft = beginningRouting(this.#draft, pending.map(legKey));
		for (const ends of pending) {
			const key = legKey(ends);
			if (retryingRefusals) this.#answers.delete(key);
			if (this.#asking?.key === key || this.#queue.some((queued) => legKey(queued) === key))
				continue;
			this.#queue.push(ends);
		}
		this.#dropUnwanted();
		this.#ask();
	}

	/** Asks about the oldest leg still waiting, unless one is out. */
	#ask(): void {
		while (this.#asking === null) {
			const ends = this.#queue.shift();
			if (ends === undefined) return;
			const key = legKey(ends);
			if (!isWaiting(this.#draft, key)) continue;
			const controller = new AbortController();
			this.#asking = { key, controller };
			void this.#await(ends, this.#parts.router.route(ends, controller.signal), controller);
		}
	}

	async #await(
		ends: TrailLegEnds,
		answer: Promise<LegRoute | null>,
		controller: AbortController
	): Promise<void> {
		const route = await answer;
		if (this.#asking?.controller !== controller) return;
		if (route !== null) this.#answers.set(legKey(ends), route);
		this.#asking = null;
		this.#draft =
			route === null
				? abandoningRouting(this.#draft, ends)
				: this.#namingUnnamed(applyingRoute(this.#draft, ends, route));
		this.#lineDidChange();
		this.#ask();
	}

	/**
	 * `draft` with every stop nothing has named named after the way under it,
	 * from the regions the router holds: those a leg was routed over, and
	 * nothing fetched for it.
	 */
	#namingUnnamed(draft: TrailDraft): TrailDraft {
		let named = draft;
		for (const stop of draft.stops) {
			const name = stop.name === '' ? this.#parts.router.trailName(stop) : null;
			if (name !== null) named = describingStop(named, stop.id, stop, { name });
		}
		return named;
	}

	/** Gives up on the question out when an edit took its leg away. */
	#dropUnwanted(): void {
		if (this.#asking === null || isWaiting(this.#draft, this.#asking.key)) return;
		this.#asking.controller.abort();
		this.#asking = null;
	}

	#cancelRouting(): void {
		this.#asking?.controller.abort();
		this.#asking = null;
		this.#queue = [];
		this.#draft = stoppingRouting(this.#draft);
	}

	// MARK: Measuring the climb

	/** The line moved: its climb goes at once, and is asked again once the drawing settles. */
	#lineDidChange(): void {
		this.#forget();
		this.#isWaiting = true;
		this.#cancelQuiet = this.#parts.schedule(() => {
			this.#settle();
		}, QUIET_MILLISECONDS);
	}

	/** Drops the climb, the question out about it, and the wait before the next. */
	#forget(): void {
		this.#cancelQuiet?.();
		this.#cancelQuiet = null;
		this.#isWaiting = false;
		this.#measurement?.abort();
		this.#measurement = null;
		this.#isMeasuring = false;
		this.#samples = null;
	}

	/** The drawing stood still: one question, about the line as it stands and the stops with no height. */
	#settle(): void {
		this.#cancelQuiet = null;
		this.#isWaiting = false;
		const route = this.#route;
		const measuresLine = !isRouting(this.#draft) && route.length > 1;
		const indexes = measuresLine ? sampleIndexes(route.length) : [];
		const unmeasured = this.#draft.stops.filter((stop) => stop.heightMeters === null);
		if (indexes.length === 0 && unmeasured.length === 0) return;
		const asked = [
			...indexes.flatMap((index) => route[index] ?? []),
			...unmeasured.map(({ latitude, longitude }) => ({ latitude, longitude }))
		];
		const controller = new AbortController();
		this.#measurement = controller;
		this.#isMeasuring = measuresLine;
		void this.#measure(this.#parts.heights(asked, controller.signal), controller, {
			route,
			indexes,
			unmeasured
		});
	}

	async #measure(
		answer: ReturnType<HeightReader>,
		controller: AbortController,
		asked: {
			readonly route: readonly Coordinate[];
			readonly indexes: readonly number[];
			readonly unmeasured: readonly TrailStop[];
		}
	): Promise<void> {
		const heights = await answer;
		if (this.#measurement !== controller) return;
		this.#measurement = null;
		this.#isMeasuring = false;
		if (heights.status !== 'read') return;
		const { route, indexes, unmeasured } = asked;
		if (indexes.length > 0) {
			this.#samples = lineHeights(route, indexes, heights.heights.slice(0, indexes.length));
		}
		let draft = this.#draft;
		unmeasured.forEach((stop, at) => {
			const height = heights.heights[indexes.length + at];
			if (height === undefined || !Number.isFinite(height)) return;
			draft = describingStop(draft, stop.id, stop, { heightMeters: height });
		});
		this.#draft = draft;
	}

	/**
	 * What OpenStreetMap says of the line, over the graph its legs were
	 * routed over, once none is waiting (TrailDraftShading.swift:205-218).
	 * `null` for no line, and where the router does not hold every region.
	 */
	#measureTrail(): TrailAnalysis | null {
		const route = this.#route;
		if (isRouting(this.#draft) || route.length < 2) return null;
		const graph = this.#parts.router.graphAround(route);
		return graph === null ? null : measuredTrail(route, this.#draft.legs, graph);
	}
}

/** The line as points, each with the height measured along it where it has been. */
function heighted(route: readonly Coordinate[], samples: LineHeights | null): RoutePoint[] {
	const heights = samples === null ? null : heightsAlong(samples, route);
	return route.map(({ latitude, longitude }, index) => {
		const elevation = heights?.[index];
		return elevation === undefined ? { latitude, longitude } : { latitude, longitude, elevation };
	});
}
