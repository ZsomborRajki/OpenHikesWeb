//
// One edit of a line, as a value: the line the editor opened, the steps made
// on it, the line they leave, and where the two handles stand on that line.
// The iOS app's `RouteTrimSession` and its steps (RouteTrimSession.swift,
// RouteTrimSession+Steps.swift), less what waits: every change here is a
// function from one session to the next, and the model (`route-editor.svelte.ts`)
// holds the session, asks the router, and keeps one change at a time.
//
// THE CUTS AND THE STEPS
//
// The handles cut the line's ends. A step is made on the line the cuts
// leave, because that is the line the hiker sees: the cuts are kept as a
// step of their own first, and the handles go back to the ends of what is
// left. Undo gives them back as cuts. Picking a stretch out turns the same
// two handles to choosing what a step works on, and they cut nothing while
// they do; leaving the stretch alone gives them back to the cuts they were.
//
// AN EDIT KEEPS WHOLE MILLIMETERS
//
// A cut stands on a whole millimeter, and a step's distances are kept to
// one, and a stretch that reaches the line's end says so rather than how
// long the line was. So an edit written into the page's address
// (`edit-link.ts`) is the edit itself, and the edit read back from it is the
// one that was made. A millimeter moves nothing a hiker can see, or the
// half-meter snap of a cut.
//

import type { Coordinate } from '#lib/general/geodesy.ts';
import { isSameLine, type EditPoint } from './edit-point.ts';
import { endSpot, measuredLine, startSpot, timeAtCut, type MeasuredLine } from './measured-line.ts';
import {
	applyingSteps,
	endsMeetAt,
	MAXIMUM_PATH_COORDINATES,
	pathCoordinateCount,
	type RouteStep
} from './route-steps.ts';
import {
	endPauseOf,
	NO_END_PAUSES,
	takesOffPause,
	trimmed,
	type CutHandle,
	type EndPauses,
	type Stretch
} from './route-trim.ts';

export interface EditSession {
	/** The line the editor opened, which no step changes. */
	readonly whole: readonly EditPoint[];
	readonly steps: readonly RouteStep[];
	/** `whole` with `steps` applied, measured: what the handles stand on. */
	readonly line: MeasuredLine;
	readonly startMeters: number;
	readonly endMeters: number;
	/** The pauses on the line's own ends the cuts take off, which no distance can say (RouteTrim.EndPauses). */
	readonly pausesTakenOff: EndPauses;
	/** Whether the handles pick a stretch out rather than cut the ends off. */
	readonly isSelectingStretch: boolean;
	/** Whether the last step is the cuts, made a step only so a stretch could be picked out. */
	readonly trimStepIsOnlyForTheStretch: boolean;
}

/** A hold on the line for a pull: the stretch it redraws, the spot it goes through, and the edit it was taken on. */
export interface Grip {
	readonly stretch: Stretch;
	readonly via: Coordinate;
	readonly ground: EditSession;
}

/** Where the two handles stand, and the pauses they take off. */
export interface Cuts {
	readonly stretch: Stretch;
	readonly pauses: EndPauses;
}

/**
 * Why a step was not made: its paths would be more than a line keeps (the
 * app's), or the steps more than an edit keeps (the web's own).
 */
type StepRefusal = 'tooMuchToKeep' | 'tooManySteps';

export type StepOutcome =
	| { readonly status: 'made'; readonly session: EditSession }
	| { readonly status: 'refused'; readonly problem: StepRefusal }
	/** The step did not fit the line, which it would have left as it was. */
	| { readonly status: 'unchanged' };

/** The least a trim may leave (RouteTrimSession.swift:50). */
const MINIMUM_KEPT_METERS = 50;
/** How near its end a cut has to be to stand on it (RouteTrimSession.swift:52). */
const END_TOLERANCE_METERS = 0.5;
/** The least a stretch picked out may be (RouteTrimSession.swift:56). */
const MINIMUM_STRETCH_METERS = 10;
/** The furthest a junction may be from a pull and still bound it (RouteTrimSession+Steps.swift:58). */
const MAXIMUM_PULL_METERS = 3000;
/** The most steps one edit keeps: the web's own, so an edit always fits the address it is kept in. */
export const MAXIMUM_STEPS = 100;
/**
 * How far one step of a handle moves its cut, as a share of the line: an
 * arrow key on the chart's handle or the map's, as the app's chart and
 * VoiceOver step one (RouteTrimChart.swift:127, MapRouteTrim.swift:119).
 */
export const CUT_STEP = 0.02;
/** A long step, five of them: Page Up or Page Down on the chart, Shift and an arrow on the map. */
export const LONG_CUT_STEP = 0.1;
const MILLIMETERS_PER_METER = 1000;
/** A new stretch is picked out on the middle third of the line. */
const THIRDS = 3;

/** An edit of `whole` with nothing done, or `steps` made and `cuts` placed; `null` for less than a line. */
export function openedSession(
	whole: readonly EditPoint[],
	steps: readonly RouteStep[] = [],
	cuts?: Cuts
): EditSession | null {
	return whole.length < 2 ? null : sessionOf(whole, steps, cuts);
}

/** Start Over: every step and cut left out, the line as it was opened. */
export function startingOver(session: EditSession): EditSession {
	return sessionOf(session.whole, []);
}

/** An edit of `whole`, a line, with `steps` made and `cuts` placed. */
function sessionOf(
	whole: readonly EditPoint[],
	steps: readonly RouteStep[],
	cuts?: Cuts
): EditSession {
	const line = measuredLine(applyingSteps(steps, whole).route);
	return placed(
		{
			whole,
			steps,
			line,
			startMeters: 0,
			endMeters: line.totalMeters,
			pausesTakenOff: NO_END_PAUSES,
			isSelectingStretch: false,
			trimStepIsOnlyForTheStretch: false
		},
		cuts
	);
}

// MARK: The cuts

/** Whether the cut at `handle` takes anything off: it has left its end, or takes off the pause there. */
function cuts(session: EditSession, handle: CutHandle): boolean {
	if (session.isSelectingStretch) return false;
	if (takesOffPause(session.pausesTakenOff, handle)) return true;
	return handle === 'start'
		? session.startMeters > 0
		: session.endMeters < session.line.totalMeters;
}

/** Whether either cut takes anything off. */
export function isTrimmed(session: EditSession): boolean {
	return cuts(session, 'start') || cuts(session, 'end');
}

/** What the handles keep, or pick out. */
export function keptStretch({ startMeters, endMeters }: EditSession): Stretch {
	return { from: startMeters, to: Math.max(startMeters, endMeters) };
}

/** Whether the edit changes the line: a cut, or a step. Not while a stretch is being picked out. */
export function hasChanges(session: EditSession): boolean {
	return !session.isSelectingStretch && (session.steps.length > 0 || isTrimmed(session));
}

/** A walk shared without times can still be trimmed or repaired. Reordering or extending it makes a plan. */
export function preservesUntimedWalk({ whole, steps }: EditSession): boolean {
	return (
		!whole.some((point) => point.seconds !== undefined) &&
		steps.every(({ kind }) => kind === 'trim' || kind === 'pause' || kind === 'replace')
	);
}

/**
 * The session with the cut at `handle` moved to `meters`, held inside the
 * line and short of the other, 50 m short, or 10 m picking a stretch. A
 * handle moved by hand no longer takes off a pause on its end. The same
 * session when it did not move (RouteTrimSession.swift:334-348).
 */
export function movingCut(session: EditSession, handle: CutHandle, meters: number): EditSession {
	const total = session.line.totalMeters;
	if (!(total > 0) || !Number.isFinite(meters)) return session;
	const gap = Math.min(
		session.isSelectingStretch ? MINIMUM_STRETCH_METERS : MINIMUM_KEPT_METERS,
		total
	);
	const { startMeters, endMeters } = session;
	const moved =
		handle === 'start'
			? {
					startMeters: cutPosition(
						Math.min(Math.max(meters, 0), Math.max(endMeters - gap, 0)),
						total
					),
					endMeters
				}
			: {
					startMeters,
					endMeters: cutPosition(
						Math.max(Math.min(meters, total), Math.min(startMeters + gap, total)),
						total
					)
				};
	if (moved.startMeters === startMeters && moved.endMeters === endMeters) return session;
	return { ...session, ...moved, pausesTakenOff: session.pausesTakenOff & ~endPauseOf(handle) };
}

/** The cut at `handle` stepped on along the line, `by` 1, or back, `by` -1: a step, or a long one. */
export function steppingCut(
	session: EditSession,
	handle: CutHandle,
	by: 1 | -1,
	isLong: boolean
): EditSession {
	const meters = handle === 'start' ? session.startMeters : session.endMeters;
	const step = session.line.totalMeters * (isLong ? LONG_CUT_STEP : CUT_STEP);
	return movingCut(session, handle, meters + by * step);
}

/** Where the cut at `handle` stands on the map. A stretch picked out keeps a pause at its edge on its side. */
export function spotOf(session: EditSession, handle: CutHandle): Coordinate {
	const takingOffPause =
		session.isSelectingStretch || takesOffPause(session.pausesTakenOff, handle);
	return handle === 'start'
		? startSpot(session.line, session.startMeters, takingOffPause)
		: endSpot(session.line, session.endMeters, takingOffPause);
}

/** Where the kept line ends on the map: the cut, or the line's own end while a stretch is picked out. */
function keptSpotOf(session: EditSession, handle: CutHandle): Coordinate {
	if (!session.isSelectingStretch) return spotOf(session, handle);
	const { line } = session;
	return handle === 'start' ? startSpot(line, 0) : endSpot(line, line.totalMeters);
}

/** The clock at the cut at `handle`, or `undefined` where the line has none there. */
export function timeAtHandle(session: EditSession, handle: CutHandle): number | undefined {
	const meters = handle === 'start' ? session.startMeters : session.endMeters;
	return timeAtCut(session.line, handle, meters, takesOffPause(session.pausesTakenOff, handle));
}

/** Whether what the cuts keep already ends where it began: there is nothing to double back or close. */
export function keptEndsMeet(session: EditSession): boolean {
	return endsMeetAt(keptSpotOf(session, 'start'), keptSpotOf(session, 'end'));
}

/** Whether the handles picking a stretch out have the whole line between them, which is nothing to take out. */
export function picksWholeLine(session: EditSession): boolean {
	return (
		session.isSelectingStretch &&
		session.startMeters <= END_TOLERANCE_METERS &&
		session.endMeters >= session.line.totalMeters - END_TOLERANCE_METERS
	);
}

/** Whether the start handle marks where a loop could begin instead: a loop, its start cut and its end not. */
export function canStartLoopAtCut(session: EditSession): boolean {
	return (
		session.line.shape === 'loop' &&
		!session.isSelectingStretch &&
		cuts(session, 'start') &&
		!cuts(session, 'end') &&
		session.pausesTakenOff === NO_END_PAUSES
	);
}

/** The line the edit leaves: the steps' line, cut. */
export function editedRoute(session: EditSession): readonly EditPoint[] {
	const { line } = session;
	if (!isTrimmed(session)) return line.route;
	const kept = trimmed(line.route, line.distances, keptStretch(session), session.pausesTakenOff);
	return kept.length > 1 ? kept : line.route;
}

/** The cuts as an edit keeps them: whole millimeters, and a cut on the line's end the end itself. */
export function currentCuts(session: EditSession): Cuts {
	return { stretch: stepStretch(session, keptStretch(session)), pauses: session.pausesTakenOff };
}

/**
 * The steps and the cuts an address keeps of `session`: while a stretch is
 * picked out, what leaving it alone would give back.
 */
export function addressedEdit(session: EditSession): {
	readonly steps: readonly RouteStep[];
	readonly cuts: Cuts;
} {
	if (!session.isSelectingStretch) return { steps: session.steps, cuts: currentCuts(session) };
	const last = session.steps.at(-1);
	if (session.trimStepIsOnlyForTheStretch && last?.kind === 'trim') {
		return {
			steps: session.steps.slice(0, -1),
			cuts: { stretch: last.stretch, pauses: last.endPauses }
		};
	}
	return {
		steps: session.steps,
		cuts: { stretch: { from: 0, to: Infinity }, pauses: NO_END_PAUSES }
	};
}

/** Restore a committed edit. A cut alone leaves the measured line and its junctions intact. */
export function restoredSession(
	session: EditSession,
	saved: ReturnType<typeof addressedEdit>
): EditSession {
	return session.steps === saved.steps
		? placed(session, saved.cuts)
		: sessionOf(session.whole, saved.steps, saved.cuts);
}

/** Work back through a link only when local history runs out. The last cuts
 * belong to the line after its steps, so they come off first. */
export function beforeLink(session: EditSession): EditSession | null {
	return isTrimmed(session) ? placed(session, undefined) : undoing(session);
}

// MARK: Not on foot

/** The carried end at `handle`'s end of the line, while it is there to take off. */
export function carriedEndAt(session: EditSession, handle: CutHandle): Stretch | null {
	if (session.isSelectingStretch) return null;
	const { leading, trailing } = session.line.carriedEnds;
	const end = handle === 'start' ? leading : trailing;
	return end === null || hasTakenOff(session, handle, end.stretch) ? null : end.stretch;
}

/**
 * The session with the carried end at `handle` cut off. A drive that ends
 * the line paused has no length, so its inner edge is the line's own end:
 * the cut stands there and takes off the pause (RouteTrimSession.swift:377-388).
 */
export function takingOff(session: EditSession, handle: CutHandle): EditSession {
	const stretch = carriedEndAt(session, handle);
	if (stretch === null) return session;
	const edge = innerEdge(stretch, handle, session.line.totalMeters);
	const moved = movingCut(session, handle, edge);
	const isOnTheEnd = handle === 'start' ? edge <= 0 : edge >= session.line.totalMeters;
	return isOnTheEnd
		? { ...moved, pausesTakenOff: moved.pausesTakenOff | endPauseOf(handle) }
		: moved;
}

/** Whether the cut at `handle` stands at the carried stretch's inner edge or past it, and cuts. */
function hasTakenOff(session: EditSession, handle: CutHandle, stretch: Stretch): boolean {
	const edge = innerEdge(stretch, handle, session.line.totalMeters);
	const isPast = handle === 'start' ? session.startMeters >= edge : session.endMeters <= edge;
	return isPast && cuts(session, handle);
}

/** The edge of a carried stretch the walk is on, where a cut placed on it stands. */
function innerEdge(stretch: Stretch, handle: CutHandle, total: number): number {
	return cutPosition(handle === 'start' ? stretch.to : stretch.from, total);
}

/**
 * Where a cut `meters` along a line `total` meters long stands: on the
 * line's end itself, or on a whole millimeter, as an edit keeps it (see the
 * file header).
 */
function cutPosition(meters: number, total: number): number {
	return meters >= total ? total : wholeMillimeters(meters);
}

// MARK: Steps

/**
 * The session with `step` made on the line the cuts leave, the cuts kept as
 * a step of their own first (RouteTrimSession+Steps.swift:109-120).
 */
export function makingStep(session: EditSession, step: RouteStep): StepOutcome {
	const trim = isTrimmed(session) ? trimStep(session) : null;
	const next = [...session.steps, ...(trim === null ? [] : [trim]), step];
	if (next.length > MAXIMUM_STEPS) return { status: 'refused', problem: 'tooManySteps' };
	if (pathCoordinateCount(next) > MAXIMUM_PATH_COORDINATES) {
		return { status: 'refused', problem: 'tooMuchToKeep' };
	}
	const made = redrawn(session, next, { isNewStep: true });
	return made === null ? { status: 'unchanged' } : { status: 'made', session: made };
}

/** `stretch` as a step keeps it: whole millimeters, and the line's end as the end (see the file header). */
export function stepStretch({ line }: EditSession, { from, to }: Stretch): Stretch {
	return {
		from: wholeMillimeters(from),
		to: to >= line.totalMeters ? Infinity : wholeMillimeters(to)
	};
}

/** `meters` to the nearest millimeter. */
export function wholeMillimeters(meters: number): number {
	return Math.round(meters * MILLIMETERS_PER_METER) / MILLIMETERS_PER_METER;
}

/** The last step taken back; a cut made a step when it was made is a cut again. */
export function undoing(session: EditSession): EditSession | null {
	const next = [...session.steps];
	const popped = next.pop();
	let given: Cuts | undefined;
	if (popped?.kind === 'trim') {
		given = { stretch: popped.stretch, pauses: popped.endPauses };
	} else {
		const before = next.at(-1);
		if (before?.kind === 'trim') {
			next.pop();
			given = { stretch: before.stretch, pauses: before.endPauses };
		}
	}
	return popped === undefined
		? null
		: redrawn(session, next, given === undefined ? {} : { cuts: given });
}

/** The handles turned to picking a stretch out, on the middle third of what the cuts leave. */
export function beginningStretch(session: EditSession): EditSession | null {
	if (session.isSelectingStretch) return null;
	const trim = isTrimmed(session) ? trimStep(session) : null;
	const picking = redrawn(session, trim === null ? session.steps : [...session.steps, trim], {
		selectingStretch: true,
		onlyForTheStretch: trim !== null
	});
	if (picking === null) return null;
	const total = picking.line.totalMeters;
	return placed(picking, {
		stretch: { from: total / THIRDS, to: (total * 2) / THIRDS },
		pauses: NO_END_PAUSES
	});
}

/** The stretch left alone: the handles back on the cuts they were. */
export function endingStretch(session: EditSession): EditSession | null {
	if (!session.isSelectingStretch) return null;
	const last = session.steps.at(-1);
	if (session.trimStepIsOnlyForTheStretch && last?.kind === 'trim') {
		return redrawn(session, session.steps.slice(0, -1), {
			cuts: { stretch: last.stretch, pauses: last.endPauses }
		});
	}
	return redrawn(session, session.steps);
}

/**
 * The loop begun where its start handle stands. What the cut took off the
 * start goes on after the end, so the cut is no step of its own.
 */
export function startingLoopAtCut(session: EditSession): StepOutcome {
	if (!canStartLoopAtCut(session)) return { status: 'unchanged' };
	const step: RouteStep = { kind: 'startAt', meters: wholeMillimeters(session.startMeters) };
	if (session.steps.length + 1 > MAXIMUM_STEPS)
		return { status: 'refused', problem: 'tooManySteps' };
	const made = redrawn(session, [...session.steps, step]);
	return made === null ? { status: 'unchanged' } : { status: 'made', session: made };
}

/**
 * The stretch a pull `meters` along the line redraws: from the junction
 * before it to the one after, inside what the cuts leave, or `reach` either
 * side where none is known within 3 km (RouteTrimSession+Steps.swift:279-289).
 */
export function pullBounds(
	session: EditSession,
	meters: number,
	reach: number,
	junctionMeters: readonly number[]
): Stretch | null {
	if (session.isSelectingStretch) return null;
	const kept = keptStretch(session);
	const margin = MINIMUM_STRETCH_METERS / 2;
	if (!(meters > kept.from + margin && meters < kept.to - margin)) return null;
	const before = junctionMeters.findLast(
		(junction) => junction <= meters - margin && meters - junction <= MAXIMUM_PULL_METERS
	);
	const after = junctionMeters.find(
		(junction) => junction >= meters + margin && junction - meters <= MAXIMUM_PULL_METERS
	);
	const from = Math.max(before ?? meters - Math.max(reach, margin), kept.from);
	const to = Math.min(after ?? meters + Math.max(reach, margin), kept.to);
	return to > from ? { from, to } : null;
}

/**
 * `stretch`, measured on the line the handles stand on, as a step made on
 * what the cuts leave measures it: from the start cut. One that reaches the
 * end cut reaches the end of that line, whatever a made point there measures.
 */
export function stretchOnKeptLine(session: EditSession, { from, to }: Stretch): Stretch {
	const begins = cuts(session, 'start') ? session.startMeters : 0;
	return {
		from: wholeMillimeters(Math.max(from - begins, 0)),
		to: to >= keptStretch(session).to ? Infinity : wholeMillimeters(to - begins)
	};
}

/** The cuts as a step of their own. */
function trimStep(session: EditSession): RouteStep {
	return { kind: 'trim', stretch: currentCuts(session).stretch, endPauses: session.pausesTakenOff };
}

interface Redraw {
	readonly cuts?: Cuts;
	readonly selectingStretch?: boolean;
	readonly onlyForTheStretch?: boolean;
	/** Whether the last step is one being made, which has to change the line to be kept. */
	readonly isNewStep?: boolean;
}

/**
 * The line drawn again with `next` made on it, and the handles where `cuts`
 * says, or on its ends; `null` when that changes nothing
 * (RouteTrimSession.swift:600-643).
 */
export function redrawn(
	session: EditSession,
	next: readonly RouteStep[],
	redraw: Redraw = {}
): EditSession | null {
	const {
		cuts: given,
		selectingStretch = false,
		onlyForTheStretch = false,
		isNewStep = false
	} = redraw;
	const applied = applyingSteps(next, session.whole);
	if (isNewStep && !applied.lastStepChangedLine) return null;
	const isSame = isSameLine(applied.route, session.line.route);
	const isUnchanged =
		isSame &&
		next.length >= session.steps.length &&
		selectingStretch === session.isSelectingStretch;
	if (isUnchanged) return null;
	const line = isSame ? session.line : measuredLine(applied.route);
	return placed(
		{
			...session,
			steps: next,
			line,
			isSelectingStretch: selectingStretch,
			trimStepIsOnlyForTheStretch: onlyForTheStretch
		},
		given
	);
}

/** `session` with its handles where `given` says, or on the line's ends. */
function placed(session: EditSession, given: Cuts | undefined): EditSession {
	const total = session.line.totalMeters;
	const startMeters = Math.min(Math.max(given?.stretch.from ?? 0, 0), total);
	const endMeters = Math.min(Math.max(given?.stretch.to ?? total, startMeters), total);
	return { ...session, startMeters, endMeters, pausesTakenOff: given?.pauses ?? NO_END_PAUSES };
}
