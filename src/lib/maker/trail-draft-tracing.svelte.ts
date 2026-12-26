// TrailDraftTracing.swift. Hold strokes in drawing order so a second
// stroke can start on the first before its path arrives. The provisional
// line is a complete, dashed drawing in the link from the moment of lift.
// A deliberate edit of that drawing takes ownership of it. History keeps
// the unanswered questions too, so Undo can resume a canceled match.
import {
	isRepresentable,
	LATITUDE_LIMIT,
	longitudeNear,
	type Coordinate
} from '#lib/general/geodesy.ts';
import { COORDINATE_FACTOR } from '#lib/hikes/polyline.ts';
import { asStroke, type TrailStroke } from '#lib/routing/trail-stroke.ts';
import { fits, MAX_INTERIOR } from './drawing-link.ts';
import { loose, type Trace } from './trail-stroke-tracer.ts';
import { placeTrace } from './trail-trace-plan.ts';
import type { TrailLeg } from './trail-leg.ts';
import { rebuilt, settingReturnsToStart, type TrailDraft, type TrailStop } from './trail-draft.ts';

export type TraceStroke = (stroke: TrailStroke, signal: AbortSignal) => Promise<Trace>;

// Rounding the last fraction of a degree to six decimals in the link
// or seven in a GPX file must not carry a point past the iOS map edge.
const lastLatitude = Math.floor(LATITUDE_LIMIT * COORDINATE_FACTOR) / COORDINATE_FACTOR;

function drawable(point: Coordinate) {
	return isRepresentable(point) && Math.abs(point.latitude) <= lastLatitude;
}

interface Held {
	readonly stroke: TrailStroke;
	readonly points: readonly TrailStop[];
	readonly ways: readonly TrailLeg[];
	readonly first: boolean;
	readonly closed: boolean;
	readonly startWasOpen: boolean;
}
export interface Pending {
	readonly base: TrailDraft;
	readonly ownLoop: boolean;
	readonly lines: readonly Held[];
}
export interface Drawing {
	readonly draft: TrailDraft;
	readonly pending: Pending | null;
}

function hold(before: TrailDraft, stroke: TrailStroke, id: () => string, old?: Held) {
	const draft = placeTrace(before, stroke, loose(stroke), id, old?.points);
	const points = draft.stops.filter((p) => !before.stops.includes(p));
	const prior = new Set(before.legs);
	const ways = draft.legs.filter((l) => l.drawing && !prior.has(l));
	const first = before.stops.length === 1 && draft.stops.at(-1) === before.stops[0];
	const line = {
		stroke,
		points,
		ways,
		first,
		closed: draft.returnsToStart && !before.returnsToStart,
		startWasOpen: before.startIsOpen
	};
	return { draft, line };
}

// Lift in reverse order. Stop where an edit took a line out of its
// place, so its replacement cannot overwrite the edit beneath it.
function lift(draft: TrailDraft, line: Held) {
	const count = line.points.length;
	const index = line.first ? 0 : draft.stops.length - count;
	if (line.first && draft.stops.length !== count + 1) return null;
	if (!line.points.every((p, i) => draft.stops[index + i]?.id === p.id)) return null;
	if (!line.ways.every((l) => draft.legs.includes(l))) return null;
	const stops = [...draft.stops];
	stops.splice(index, count);
	return rebuilt({
		...draft,
		stops,
		startIsOpen: line.startWasOpen,
		returnsToStart: draft.returnsToStart && !line.closed,
		legs: draft.legs.filter((l) => !line.ways.includes(l))
	});
}

function remaining(next: TrailDraft, pending: Pending): Pending | null {
	let base = next;
	const lines: Held[] = [];
	for (const line of pending.lines.toReversed()) {
		const lifted = lift(base, line);
		if (!lifted) break;
		lines.unshift(line);
		base = lifted;
	}
	const ownLoop = next.returnsToStart && !lines.some((line) => line.closed);
	return lines.length ? { base, lines, ownLoop } : null;
}

function replace(pending: Pending, line: Held, trace: Trace, id: () => string): Drawing {
	const { ownLoop } = pending;
	const keepLoop = (d: TrailDraft) => (ownLoop ? settingReturnsToStart(d, true) : d);
	const base = keepLoop(placeTrace(pending.base, line.stroke, trace, id, line.points));
	const lines: Held[] = [];
	let draft = base;
	for (const next of pending.lines.slice(1)) {
		const put = hold(draft, next.stroke, id, next);
		lines.push(put.line);
		draft = keepLoop(put.draft);
	}
	return { draft, pending: lines.length ? { base, lines, ownLoop } : null };
}

export class TrailDraftTracing {
	#pending = $state.raw<Pending | null>(null);
	#problem = $state<'limit' | 'outside' | 'short' | null>(null);
	#request: AbortController | null = null;
	readonly #found = new WeakMap<TrailStroke, Trace>();
	readonly #id: () => string;
	readonly #trace: TraceStroke | undefined;

	constructor(id: () => string, trace?: TraceStroke) {
		this.#id = id;
		this.#trace = trace;
	}
	get pending() {
		return this.#pending;
	}
	get problem() {
		return this.#problem;
	}

	fits(draft: TrailDraft) {
		if (!fits(draft)) this.#problem = 'limit';
		else if (draft.legs.some((leg) => leg.drawing && !leg.coordinates.every(drawable)))
			this.#problem = 'outside';
		else return true;
		return false;
	}

	draw(draft: TrailDraft, points: readonly Coordinate[], reach: number): Drawing | null {
		this.#problem = 'limit';
		if (points.length > MAX_INTERIOR + 2) return null;
		const coordinates = points.map(({ latitude, longitude }) => ({
			latitude,
			longitude: longitudeNear(longitude, 0)
		}));
		if (!coordinates.every(drawable)) {
			this.#problem = 'outside';
			return null;
		}
		const stroke = asStroke(coordinates, reach);
		if (!stroke) {
			this.#problem = 'short';
			return null;
		}
		const { draft: drawn, line } = hold(draft, stroke, this.#id);
		if (!this.fits(drawn)) return null;
		this.#problem = null;
		// TrailStroke.maximumReachMeters
		const ask = draft.followsPaths && stroke.reach <= 400 && !!this.#trace;
		if (!ask) this.#found.set(line.stroke, loose(stroke));
		return { draft: drawn, pending: this.#queue(ask, line, draft) };
	}
	#queue(ask: boolean, line: Held, draft: TrailDraft) {
		return ask || this.#pending
			? {
					ownLoop: this.#pending?.ownLoop ?? draft.returnsToStart,
					base: this.#pending?.base ?? draft,
					lines: [...(this.#pending?.lines ?? []), line]
				}
			: null;
	}

	edit(next: TrailDraft, commit: (drawing: Drawing) => void) {
		this.#problem = null;
		if (!this.#pending) return;
		const kept = remaining(next, this.#pending);
		if (kept?.lines[0] !== this.#pending.lines[0]) this.reset();
		if (kept) void this.resolve(kept, commit);
	}

	reset(pending: Pending | null = null) {
		this.#request?.abort();
		this.#request = null;
		this.#pending = pending;
		this.#problem = null;
	}

	async resolve(pending: Pending, commit: (drawing: Drawing) => void) {
		this.#pending = pending;
		if (this.#request) return;
		const [line] = pending.lines;
		if (!line || !this.#trace) return;
		const controller = new AbortController();
		this.#request = controller;
		const trace = await (this.#found.get(line.stroke) ??
			this.#trace(line.stroke, controller.signal));
		if (controller.signal.aborted) return;
		this.#found.set(line.stroke, trace);
		this.#request = null;
		const drawing = replace(this.#pending, line, trace, this.#id);
		if (!this.fits(drawing.draft)) {
			this.#pending = null;
			return;
		}
		this.#pending = drawing.pending;
		commit(drawing);
	}
}
