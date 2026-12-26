//
// The edit on show: a hike's line, what has been done to it, and everything
// that answers for it. The iOS app's `RouteTrimSession` as a model
// (RouteTrimSession.swift, RouteTrimSession+Steps.swift); the edit itself is
// a value (`edit-session.ts`), and this holds it.
//
// ONE CHANGE AT A TIME
//
// Most steps are made at once. Follow Trails, Close Loop and a pull ask the
// router first, and nothing else that changes the line starts until the
// answer has landed: no second step, no Undo, no Start Over. The handles
// still move. An answer lands only on the edit it was asked about: a handle
// moved while a way was being found is a new question, so the one out is
// given up on, and its answer, if it comes, is dropped. A handle taken in
// hand gives it up as it starts to move (`beginDrag`), so no answer lands
// under a drag the hiker is still making.
//
// WHERE AN EDIT IS KEPT
//
// An edit of a shared hike lives in the page's address (`fragment`,
// `edit-link.ts`), so a reload keeps it and the address can be sent. An edit
// of a dropped file lives here, and goes when the page does; each track of
// the file keeps its own while the file is open, so going to another track
// and back finds the edit as it was left, Undo and all. Either leaves as a
// GPX file of the edited line, a file's with the times it had.
//
// A PULL
//
// A press on the line takes hold of it: the stretch a pull there redraws,
// from the junction before the spot to the one after, and the spot itself,
// which the map shows as a point to drag. Let go somewhere else, the line is
// drawn through there, and the hold stays on that spot of the new line, in
// the same change, so a second drag, or the arrow keys again, move it on.
// Anything else that changes the edit lets go, and Let Go gives up a pull
// still out.
//
// THE FIGURES
//
// While nothing has changed, a shared hike's figures are the app's own, as
// its document carried them. Once something has, they are the edited line's,
// worked out as the app works them out when an edit is saved
// (`edited-figures.ts`). A file's are always its line's.
//

import { boundedTitle } from '#lib/general/bounded-text.ts';
import type { TextFile } from '#lib/general/file-saver.ts';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { gpxFile } from '#lib/hikes/gpx/gpx-writer.ts';
import {
	MAXIMUM_GPX_BYTES,
	readGpx,
	type GpxLine,
	type GpxProblem,
	type XmlParser
} from '#lib/hikes/gpx/gpx-reader.ts';
import { routeProfile, type RouteProfile } from '#lib/hikes/route-profile.ts';
import type { SharedHike } from '#lib/hikes/share-document.ts';
import type { TrailGraphLoad } from '#lib/routing/trail-graph-loader.ts';
import { junctionPasses } from '#lib/routing/trail-junctions.ts';
import { distanceBasis, lineOfGpx, lineOfHike, type EditableLine } from './editable-line.ts';
import { cutFigures, editedFigures, type CutFigures, type HikeFigures } from './edited-figures.ts';
import { editFragment, readEditFragment, type EditLinkProblem } from './edit-link.ts';
import type { EditPoint } from './edit-point.ts';
import {
	addressedEdit,
	beginningStretch,
	editedRoute,
	endingStretch,
	hasChanges,
	isTrimmed,
	keptEndsMeet,
	keptStretch,
	makingStep,
	movingCut,
	openedSession,
	picksWholeLine,
	pullBounds,
	spotOf,
	startingLoopAtCut,
	startingOver,
	steppingCut,
	stepStretch,
	stretchOnKeptLine,
	takingOff,
	type EditSession,
	type Grip,
	type StepOutcome
} from './edit-session.ts';
import { endSpot, metersAt, nearestMeters, startSpot } from './measured-line.ts';
import { wayBetween, type LegAsking, type Way } from './reroute.ts';
import { RouteHistory } from './route-history.svelte.ts';
import { routePath, type RouteStep } from './route-steps.ts';
import type { CutHandle, Stretch } from './route-trim.ts';

/** What an editor is handed: everything it asks, and everything ambient. */
export interface RouteEditorParts {
	readonly router: LegAsking;
	/** The trail graph around a line, which the junctions a pull is bounded by are read from. */
	readonly trailGraph: (
		coordinates: readonly Coordinate[],
		signal: AbortSignal
	) => Promise<TrailGraphLoad>;
	readonly parseXml: XmlParser;
	readonly now: () => Date;
	/** How many minutes the device's own time is ahead of UTC at `instant`, which a file's time with no zone is read in. */
	readonly offsetMinutesAt: (instant: number) => number;
}

/** Where the line on show came from. */
export type EditSource =
	| { readonly kind: 'trail' }
	| { readonly kind: 'link'; readonly id: string }
	| {
			readonly kind: 'file';
			readonly name: string;
			readonly lineCount: number;
			readonly lineIndex: number;
	  };

/**
 * Why a step was not made, while its alert is up:
 * - `noMappedWay`: no trail was found between the handles.
 * - `trailsUnreachable`: the trails between them could not be read, so
 *   none could be looked for; asking again may find one.
 * - `tooMuchToKeep`: the edit would keep more paths than a line keeps.
 * - `tooManySteps`: the edit has as many steps as an edit keeps.
 */
export type EditRefusal = 'noMappedWay' | 'trailsUnreachable' | 'tooMuchToKeep' | 'tooManySteps';

export type LinkOpening =
	{ readonly ok: true } | { readonly ok: false; readonly problem: EditLinkProblem };

export type FileOpening =
	| { readonly ok: true; readonly lineCount: number }
	| { readonly ok: false; readonly problem: GpxProblem };

export type DownloadOutcome =
	| { readonly ok: true; readonly file: TextFile }
	| { readonly ok: false; readonly problem: 'nothingOpen' };

/** A file chosen or dropped onto the page: its name, its size, and its text once asked for. */
export interface GpxFileSource {
	readonly name: string;
	readonly size: number;
	text(): Promise<string>;
}

/** How far from the line a press may land and still take hold of it: a press the map put on the line. */
const HOLD_REACH_METERS = 25;
/**
 * How far either side a pull reaches where no junction bounds it: the app's
 * 70 points of map (RouteTrimSession+Steps.swift:279-289) at the zoom a hike
 * is edited at, since the map's scale is the map's own.
 */
const PULL_REACH_METERS = 250;

interface Opened {
	readonly history: RouteHistory;
	readonly line: EditableLine;
	readonly source: EditSource;
	readonly session: EditSession;
}

export class RouteEditor {
	readonly #parts: RouteEditorParts;
	#opened = $state.raw<Opened | null>(null);
	#isRouting = $state(false);
	#refusal = $state<EditRefusal | null>(null);
	#junctionMeters = $state.raw<readonly number[]>([]);
	#grip = $state.raw<Grip | null>(null);

	readonly #edited = $derived(this.#opened === null ? [] : editedRoute(this.#opened.session));
	/** The line the handles stand on, which a handle moving leaves the same: what reads it waits for a step. */
	readonly #measured = $derived(this.#opened?.session.line ?? null);
	readonly #profile = $derived(this.#measured === null ? null : routeProfile(this.#measured.route));
	readonly #figures = $derived(figuresOf(this.#opened, this.#edited));
	readonly #fragment = $derived(fragmentOf(this.#opened));

	/** The lines of the file open, for its other tracks. */
	#fileLines: readonly GpxLine[] = [];
	/** The edit of each track of the file open that was left for another, at its index. */
	#fileEdits: (Opened | undefined)[] = [];
	/** The question out to the router, the edit it was asked about, and whether it is a pull's. */
	#asking: {
		readonly controller: AbortController;
		readonly ground: EditSession;
		readonly isPull: boolean;
	} | null = null;
	#junctionSearch: AbortController | null = null;
	/** Counts the files read, so a file whose text comes late does not open over a later one. */
	#fileReads = 0;

	constructor(parts: RouteEditorParts) {
		this.#parts = parts;
	}

	/** The edit, for whatever reads it further: `edit-session.ts` and `measured-line.ts` read it. */
	get session(): EditSession | null {
		return this.#opened?.session ?? null;
	}

	/** The line opened, with its title, notes, places and figures. */
	get line(): EditableLine | null {
		return this.#opened?.line ?? null;
	}

	get source(): EditSource | null {
		return this.#opened?.source ?? null;
	}

	/** The line the edit leaves, cuts and all: what a download writes. */
	get editedRoute(): readonly EditPoint[] {
		return this.#edited;
	}

	/** The heights along the line the handles stand on, for the chart, or `null` for a line with none. */
	get profile(): RouteProfile | null {
		return this.#profile;
	}

	get hasChanges(): boolean {
		return this.#opened !== null && hasChanges(this.#opened.session);
	}

	/** Whether a way is being asked of the router, which holds every other step. */
	get isRouting(): boolean {
		return this.#isRouting;
	}

	get canMakeSteps(): boolean {
		return this.#opened !== null && !this.#isRouting;
	}

	get canUndo(): boolean {
		const opened = this.#opened;
		return this.#wholeLineSession() !== null && opened?.history.canUndo(opened.session) === true;
	}

	get canRedo(): boolean {
		return this.#wholeLineSession() !== null && this.#opened?.history.canRedo === true;
	}

	/** Why the last step was not made, until it is dismissed. */
	get refusal(): EditRefusal | null {
		return this.#refusal;
	}

	/** The names of the lines in the file open, in its order: none for a shared hike. */
	get fileLines(): readonly string[] {
		return this.source?.kind === 'file'
			? this.#fileLines.map((line, index) => line.name ?? `Track ${String(index + 1)}`)
			: [];
	}

	/** The hold on the line for a pull, while there is one. */
	get grip(): Grip | null {
		return this.#grip;
	}

	/** How far along the line each junction it passes is, once they are known. */
	get junctionMeters(): readonly number[] {
		return this.#junctionMeters;
	}

	/** The edited hike's figures: see the file header. Worked out over the whole line, so not read as a handle moves. */
	get figures(): HikeFigures | null {
		return this.#figures;
	}

	/** The strip under the chart: cheap, read as a handle moves. */
	get cutFigures(): CutFigures | null {
		const opened = this.#opened;
		return opened === null ? null : cutFigures(opened.session, distanceBasis(opened.line));
	}

	/**
	 * The address's fragment for an edit of a shared hike, without its "#":
	 * empty for one that changes nothing, `null` for a file's edit, which no
	 * address keeps, or for one too long for an address.
	 */
	get fragment(): string | null {
		return this.#fragment;
	}

	// MARK: Opening

	openTrail(line: EditableLine): void {
		const session = openedSession(line.route);
		this.#open(
			session === null
				? null
				: { history: new RouteHistory(), line, source: { kind: 'trail' }, session }
		);
	}

	/** Edits the shared hike behind link `id`, as far as the address's `fragment` had edited it. */
	openHike(id: string, hike: SharedHike, fragment: string): LinkOpening {
		const line = lineOfHike(hike);
		const read = readEditFragment(fragment, line.route.length);
		const session = read.ok
			? openedSession(line.route, read.steps, read.cuts ?? undefined)
			: openedSession(line.route);
		this.#open(
			session === null
				? null
				: { history: new RouteHistory(), line, source: { kind: 'link', id }, session }
		);
		return read.ok ? { ok: true } : { ok: false, problem: read.problem };
	}

	/** Edits the first line of a GPX file called `name`, whose text is `text`. */
	openFile(text: string, name: string): FileOpening {
		const read = readGpx(text, this.#parts.parseXml, {
			now: this.#parts.now().getTime(),
			offsetMinutesAt: this.#parts.offsetMinutesAt
		});
		if (!read.ok) return read;
		this.#fileLines = read.lines;
		this.#fileEdits = [];
		this.#openFileLine(name, 0);
		return { ok: true, lineCount: read.lines.length };
	}

	/**
	 * Edits the first line of `file`, unread until now: not one past the
	 * app's limit, which is turned away before its text is read. `null` when
	 * another file was opened while this one was being read.
	 */
	async openFileFrom(file: GpxFileSource): Promise<FileOpening | null> {
		const read = ++this.#fileReads;
		if (file.size > MAXIMUM_GPX_BYTES) return { ok: false, problem: 'tooLarge' };
		let text: string;
		try {
			text = await file.text();
		} catch {
			return read === this.#fileReads ? { ok: false, problem: 'unreadable' } : null;
		}
		return read === this.#fileReads ? this.openFile(text, file.name) : null;
	}

	/** Edits another line of the file open instead: as it was left, or from scratch. */
	openFileLine(index: number): void {
		const opened = this.#opened;
		if (opened?.source.kind !== 'file' || index === opened.source.lineIndex) return;
		if (index < 0 || index >= this.#fileLines.length) return;
		this.#fileEdits[opened.source.lineIndex] = opened;
		this.#openFileLine(opened.source.name, index);
	}

	/** Puts the edit down: nothing is asked any more, nothing is shown, and a file still being read is dropped. */
	close(): void {
		this.#open(null);
		this.#fileLines = [];
		this.#fileEdits = [];
	}

	#openFileLine(name: string, index: number): void {
		const left = this.#fileEdits[index];
		if (left !== undefined) {
			this.#open(left);
			return;
		}
		const found = this.#fileLines[index];
		const line = found === undefined ? null : lineOfGpx(found, name);
		const session = line === null ? null : openedSession(line.route);
		const source: EditSource = {
			kind: 'file',
			name,
			lineCount: this.#fileLines.length,
			lineIndex: index
		};
		this.#open(
			line === null || session === null
				? null
				: { history: new RouteHistory(), line, source, session }
		);
	}

	#open(opened: Opened | null): void {
		// Whatever opens now is later than a file still being read.
		this.#fileReads += 1;
		this.#giveUpAsking();
		this.#refusal = null;
		this.#grip = null;
		this.#opened = opened;
		this.#lookForJunctions();
	}

	// MARK: The cuts

	/** Moves the cut at `handle` to `meters` along the line: what the chart's drag and its keys do. */
	moveCut(handle: CutHandle, meters: number): void {
		this.#change((session) => movingCut(session, handle, meters));
	}

	/** Steps the cut at `handle` on along the line, `by` 1, or back, `by` -1: what the map handle's keys do. */
	stepCut(handle: CutHandle, by: 1 | -1, isLong: boolean): void {
		this.#change((session) => steppingCut(session, handle, by, isLong));
	}

	/**
	 * A handle, or the spot a pull goes through, taken in hand: moving it is
	 * a new question, so a way still being found is given up on now.
	 */
	beginDrag(): void {
		this.#giveUpAsking();
	}

	/** Moves the cut at `handle` to the spot on the line nearest where its handle was let go on the map. */
	moveCutToward(handle: CutHandle, coordinate: Coordinate): void {
		this.#change((session) => {
			const anchor = handle === 'start' ? session.startMeters : session.endMeters;
			// No leg near the handle to slide along is no place to move to.
			return movingCut(
				session,
				handle,
				nearestMeters(session.line, coordinate, anchor) ?? Number.NaN
			);
		});
	}

	/** Not on Foot: cuts the drive at `handle`'s end of the line off. */
	takeOff(handle: CutHandle): void {
		this.#change((session) => takingOff(session, handle));
	}

	// MARK: Steps

	/** Change a Stretch: the handles turn to picking a stretch out. */
	beginStretch(): void {
		if (this.canMakeSteps) this.#change((session) => beginningStretch(session) ?? session);
	}

	/** Leaves the stretch alone, and gives the handles back to the cuts. */
	endStretch(): void {
		if (this.canMakeSteps) this.#change((session) => endingStretch(session) ?? session, false);
	}

	cancelStretch(): void {
		if (this.session?.isSelectingStretch !== true) return;
		this.#giveUpAsking();
		this.endStretch();
	}

	/** Draws the stretch picked out straight from one handle to the other. */
	straighten(): void {
		const session = this.#stretchSession();
		if (session !== null)
			this.#make({ kind: 'replace', stretch: pickedStretch(session), path: [] });
	}

	/** Takes the stretch picked out away, as a pause: not the whole line, which would leave none. */
	takeOut(): void {
		const session = this.#stretchSession();
		if (session !== null && !picksWholeLine(session)) {
			this.#make({ kind: 'pause', stretch: pickedStretch(session) });
		}
	}

	/**
	 * Draws the stretch picked out along mapped trails, or says there are
	 * none, or that they could not be read. Each press asks the tile server
	 * again for whatever it could not answer before.
	 */
	async followTrails(): Promise<void> {
		const session = this.#stretchSession();
		if (session === null) return;
		this.#parts.router.forgetFailures();
		const way = await this.#ask(session, {
			start: spotOf(session, 'start'),
			end: spotOf(session, 'end')
		});
		if (way === null) return;
		if (!way.isMapped) {
			this.#refusal = way.isReached ? 'noMappedWay' : 'trailsUnreachable';
			return;
		}
		this.#make({
			kind: 'replace',
			stretch: pickedStretch(session),
			path: routePath(way.coordinates)
		});
	}

	reverse(): void {
		if (this.#wholeLineSession() !== null) this.#make({ kind: 'reverse' });
	}

	/** Doubles the line back: not one whose ends already meet. */
	outAndBack(): void {
		const session = this.#wholeLineSession();
		if (session !== null && !keptEndsMeet(session)) this.#make({ kind: 'outAndBack' });
	}

	/** Joins the line's end to its start, along mapped trails where there are any, straight where not. */
	async closeLoop(): Promise<void> {
		const session = this.#wholeLineSession();
		if (session === null || keptEndsMeet(session)) return;
		const way = await this.#ask(session, {
			start: spotOf(session, 'end'),
			end: spotOf(session, 'start')
		});
		if (way === null) return;
		this.#make({ kind: 'closeLoop', path: way.isMapped ? routePath(way.coordinates) : [] });
	}

	/** Start Loop Here: the loop begun where its start handle stands. */
	startLoopHere(): void {
		const session = this.#wholeLineSession();
		if (session !== null) this.#settle(startingLoopAtCut(session));
	}

	undo(): void {
		if (this.canUndo)
			this.#change((session) => this.#opened?.history.restore(session, 'undo') ?? session, false);
	}

	redo(): void {
		if (this.canRedo)
			this.#change((session) => this.#opened?.history.restore(session, 'redo') ?? session, false);
	}

	/** Start Over: every step and cut left out, the line as it was opened. */
	startOver(): void {
		if (this.canMakeSteps && (this.hasChanges || (this.session?.steps.length ?? 0) > 0))
			this.#change(startingOver);
	}

	dismissRefusal(): void {
		this.#refusal = null;
	}

	// MARK: A pull on the map

	/**
	 * The stretch a pull `meters` along the line redraws, from the junction
	 * before it to the one after, or `reach` either side where none is near.
	 */
	pullBounds(meters: number, reach: number): Stretch | null {
		const session = this.session;
		if (session === null || !this.canMakeSteps) return null;
		return pullBounds(session, meters, reach, this.#junctionMeters);
	}

	/**
	 * Draws `stretch` through `via`: along mapped trails where the router
	 * finds them, straight through the spot where not. Made only on `ground`,
	 * the edit the pull took hold of, if it is still the one on show.
	 */
	pull(stretch: Stretch, via: Coordinate, ground = this.session): Promise<boolean> {
		return this.#pull(stretch, via, ground, null);
	}

	/**
	 * `pull`, keeping hold of the line at `via` if `hold`, the hold it was
	 * made from, is still on when it lands: in the same change as the step,
	 * so the spot on the map never goes, and neither does the focus on it.
	 */
	async #pull(
		stretch: Stretch,
		via: Coordinate,
		ground: EditSession | null,
		hold: Grip | null
	): Promise<boolean> {
		const session = this.session;
		if (
			session === null ||
			session !== ground ||
			!this.canMakeSteps ||
			session.isSelectingStretch
		) {
			return false;
		}
		// Across a pause, the walk's side of it.
		const ends = {
			start: startSpot(session.line, stretch.from, true),
			end: endSpot(session.line, stretch.to, true),
			via
		};
		const way = await this.#ask(session, ends);
		if (way === null) return false;
		const step: RouteStep = {
			kind: 'replace',
			stretch: stretchOnKeptLine(session, stretch),
			path: routePath(way.coordinates)
		};
		const isHeld = hold !== null && this.#grip === hold;
		const made = this.#make(step);
		if (made && isHeld) this.takeHold(via);
		return made;
	}

	/**
	 * Takes hold of the line at `coordinate`, on it, for a pull. Nothing
	 * where the line cannot be pulled: past a cut, or while a stretch is
	 * picked out or a way is being found.
	 */
	takeHold(coordinate: Coordinate): boolean {
		const session = this.session;
		const meters = session === null ? null : metersAt(session.line, coordinate, HOLD_REACH_METERS);
		const stretch = meters === null ? null : this.pullBounds(meters, PULL_REACH_METERS);
		this.#grip =
			session === null || stretch === null ? null : { stretch, via: coordinate, ground: session };
		return this.#grip !== null;
	}

	/** Pulls the line held through `via`, and keeps hold of it there; a pull not made puts the spot back. */
	async pullTo(via: Coordinate): Promise<boolean> {
		const grip = this.#grip;
		if (grip === null || !this.canMakeSteps) return false;
		const moved = { ...grip, via };
		this.#grip = moved;
		const pulled = await this.#pull(grip.stretch, via, grip.ground, moved);
		if (!pulled && this.#grip === moved) this.#grip = grip;
		return pulled;
	}

	/** Lets go of the line without pulling it: a pull still being found is given up on. */
	letGo(): void {
		if (this.#asking?.isPull === true) this.#giveUpAsking();
		this.#grip = null;
	}

	// MARK: Saving

	/** The edited line as a GPX file, named `title`, or for the hike when that is blank. */
	download(title?: string): DownloadOutcome {
		const opened = this.#opened;
		if (opened === null) return { ok: false, problem: 'nothingOpen' };
		const { notes, places, startsAt } = opened.line;
		const name = boundedTitle(title) ?? opened.line.title;
		return {
			ok: true,
			file: gpxFile({ title: name, notes, route: this.#edited, places, startsAt })
		};
	}

	// MARK: Changing the edit

	/** One change to the edit. A handle moved while a way is out makes that way a new question. */
	#change(change: (session: EditSession) => EditSession, record = true): void {
		const opened = this.#opened;
		if (opened === null) return;
		const next = change(opened.session);
		if (next === opened.session) return;
		if (record && !next.isSelectingStretch) opened.history.record(opened.session);
		this.#opened = { ...opened, session: next };
		if (this.#asking !== null && this.#asking.ground !== next) this.#giveUpAsking();
		if (this.#grip !== null && this.#grip.ground !== next) this.#grip = null;
		if (next.line !== opened.session.line) this.#lookForJunctions();
	}

	/** Makes `step` on the edit, or says why not. */
	#make(step: RouteStep): boolean {
		const session = this.session;
		return session !== null && this.#settle(makingStep(session, step));
	}

	/** The edit a step made, or why it was not made. */
	#settle(outcome: StepOutcome): boolean {
		if (outcome.status === 'refused') this.#refusal = outcome.problem;
		if (outcome.status !== 'made') return false;
		this.#change(() => outcome.session);
		return true;
	}

	/** The edit, while the handles pick a stretch out and a step can be made. */
	#stretchSession(): EditSession | null {
		const session = this.session;
		return session?.isSelectingStretch === true && this.canMakeSteps ? session : null;
	}

	/** The edit, while the handles cut the line's ends and a step can be made. */
	#wholeLineSession(): EditSession | null {
		const session = this.session;
		return session?.isSelectingStretch === false && this.canMakeSteps ? session : null;
	}

	/**
	 * The way between two points of `session`'s line, or `null` when the
	 * question was given up on, or the edit moved on while it was out.
	 */
	async #ask(
		session: EditSession,
		ends: { readonly start: Coordinate; readonly end: Coordinate; readonly via?: Coordinate }
	): Promise<Way | null> {
		const controller = new AbortController();
		this.#asking = { controller, ground: session, isPull: ends.via !== undefined };
		this.#isRouting = true;
		const way = await wayBetween(this.#parts.router, ends, controller.signal);
		// Anything that changed the edit meanwhile gave the question up.
		if (!this.#isAsking(controller)) return null;
		this.#asking = null;
		this.#isRouting = false;
		return way;
	}

	/** Whether the question `controller` gives up is still the one out. */
	#isAsking(controller: AbortController): boolean {
		return this.#asking?.controller === controller;
	}

	#giveUpAsking(): void {
		this.#asking?.controller.abort();
		this.#asking = null;
		this.#isRouting = false;
	}

	// MARK: Junctions

	/** Reads where the line's junctions are, for the next pull, quietly: nothing waits for it. */
	#lookForJunctions(): void {
		this.#junctionSearch?.abort();
		this.#junctionSearch = null;
		this.#junctionMeters = [];
		const line = this.session?.line;
		if (line === undefined) return;
		const controller = new AbortController();
		this.#junctionSearch = controller;
		void this.#parts.trailGraph(line.route, controller.signal).then((load) => {
			if (this.#junctionSearch !== controller || load.status !== 'loaded') return;
			this.#junctionSearch = null;
			this.#junctionMeters = junctionPasses(line.route, line.distances, load.graph);
			// A hold taken before they were known is bounded by them now.
			if (this.#grip !== null && this.canMakeSteps) this.takeHold(this.#grip.via);
		});
	}
}

/**
 * The edited hike's figures: the app's own while the line is as opened, the
 * edited line's once a cut or a step changes it, a stretch being picked out
 * on a cut line included, whose cuts are a step meanwhile.
 */
function figuresOf(opened: Opened | null, edited: readonly EditPoint[]): HikeFigures | null {
	if (opened === null) return null;
	const { line, session } = opened;
	const isAsOpened = session.steps.length === 0 && !isTrimmed(session);
	if (line.figures !== null && isAsOpened) return line.figures;
	return editedFigures(edited, distanceBasis(line));
}

/** The address's fragment for the edit of a shared hike, or `null` for a file's. */
function fragmentOf(opened: Opened | null): string | null {
	if (opened?.source.kind !== 'link') return null;
	return editFragment({ pointCount: opened.line.route.length, ...addressedEdit(opened.session) });
}

/** The stretch the handles pick out, as a step keeps it. */
function pickedStretch(session: EditSession): Stretch {
	return stepStretch(session, keptStretch(session));
}
