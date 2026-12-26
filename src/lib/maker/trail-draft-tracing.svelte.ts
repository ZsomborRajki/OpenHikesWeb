// TrailDraftTracing.swift. Hold strokes in drawing order so a second
// stroke can start on the first before its path arrives. The provisional
// line is a complete, dashed drawing in the link from the moment of lift.
// A deliberate edit of that drawing takes ownership of it. History keeps
// the unanswered questions too, so Undo can resume a canceled match.
import { isCoordinate, longitudeNear, type Coordinate } from '#lib/general/geodesy.ts';
import { asStroke, type TrailStroke } from '#lib/routing/trail-stroke.ts';
import { fits, MAX_INTERIOR } from './drawing-link.ts';
import { loose, type Trace } from './trail-stroke-tracer.ts';
import { placeTrace } from './trail-trace-plan.ts';
import type { TrailDraft } from './trail-draft.ts';

export type TraceStroke = (stroke: TrailStroke, signal: AbortSignal) => Promise<Trace>;
interface Held {
	readonly stroke: TrailStroke;
	readonly ids: string[];
}
export interface Pending {
	readonly base: TrailDraft;
	readonly lines: readonly Held[];
}
export interface Drawing {
	readonly draft: TrailDraft;
	readonly pending: Pending | null;
}

function place(draft: TrailDraft, line: Held, trace: Trace, id: () => string) {
	let index = 0;
	return placeTrace(draft, line.stroke, trace, () => (line.ids[index++] ??= id()));
}
export class TrailDraftTracing {
	#pending = $state.raw<Pending | null>(null);
	#problem = $state<'limit' | 'short' | null>(null);
	#request: AbortController | null = null;
	readonly #found = new WeakMap<Held, Trace>();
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

	draw(draft: TrailDraft, points: readonly Coordinate[], reach: number): Drawing | null {
		this.#problem = 'limit';
		if (points.length > MAX_INTERIOR + 2) return null;
		const coordinates = points.map(({ latitude, longitude }) => ({
			latitude,
			longitude: longitudeNear(longitude, 0)
		}));
		if (!coordinates.every((p) => isCoordinate(p.latitude, p.longitude))) return null;
		const stroke = asStroke(coordinates, reach);
		if (!stroke) {
			this.#problem = 'short';
			return null;
		}
		const line = { stroke, ids: [] };
		const drawn = place(draft, line, loose(stroke), this.#id);
		if (!fits(drawn)) return null;
		this.#problem = null;
		// TrailStroke.maximumReachMeters
		const ask = draft.followsPaths && stroke.reach <= 400 && !!this.#trace;
		if (!ask) this.#found.set(line, loose(stroke));
		return { draft: drawn, pending: this.#queue(ask, line, draft) };
	}
	#queue(ask: boolean, line: Held, draft: TrailDraft) {
		return ask || this.#pending
			? { base: this.#pending?.base ?? draft, lines: [...(this.#pending?.lines ?? []), line] }
			: null;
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
		const trace = await (this.#found.get(line) ?? this.#trace(line.stroke, controller.signal));
		if (controller.signal.aborted) return;
		this.#found.set(line, trace);
		this.#request = null;
		const base = place(this.#pending.base, line, trace, this.#id);
		const lines = this.#pending.lines.slice(1);
		let draft = base;
		for (const next of lines) draft = place(draft, next, loose(next.stroke), this.#id);
		if (!fits(draft)) {
			this.#pending = null;
			this.#problem = 'limit';
			return;
		}
		this.#pending = lines.length ? { base, lines } : null;
		commit({ draft, pending: this.#pending });
	}
}
