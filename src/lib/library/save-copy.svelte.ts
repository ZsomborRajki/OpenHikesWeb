import type { Catalog } from '#lib/general/catalog.ts';
import type { GpxPlace } from '#lib/hikes/gpx/gpx-reader.ts';
import { placeKindName } from '#lib/hikes/hike-figures.ts';
import type { RouteEditor } from '#lib/editor/route-editor.svelte.ts';
import type { TrailMaker } from '#lib/maker/trail-maker.svelte.ts';
import type { TrailDetail } from '#lib/trails/trail-detail.svelte.ts';
import type { SharedPlace } from '#lib/hikes/share-document.ts';
import type { LibraryHike, Problem, Result, Summary } from './hike-library.ts';
import { type Candidate, copyKey, personalCopy } from './new-hike.ts';

const untimed = {
	kind: 'trail',
	recorded: false,
	analysis: null,
	sharedBy: null,
	date: null,
	startsAt: null,
	tint: null,
	notes: null
} as const;

export function waymarked(detail: TrailDetail, places: readonly SharedPlace[]): Candidate | null {
	const { state, line, measurement, elevation } = detail;
	if (
		state.status !== 'shown' ||
		!line ||
		elevation === 'loading' ||
		detail.elevationFailed ||
		measurement.status === 'measuring'
	)
		return null;
	const { relationId, facts } = state.trail;
	return {
		changed: false,
		hike: {
			...untimed,
			...line,
			places,
			source: { kind: 'trail', relationId, facts },
			analysis: measurement.status === 'measured' ? measurement.analysis : null
		}
	};
}

export function drawing(maker: TrailMaker, template?: string, locale?: string): Candidate | null {
	if (
		maker.tracing.pending ||
		maker.awaitsHeights ||
		maker.recovery === 'pending' ||
		maker.measuredRoute.length < 2
	)
		return null;
	const { distanceMeters, climb, walkingSeconds } = maker.figures;
	if (!(distanceMeters > 0)) return null;
	const figures = {
		distanceMeters,
		...(climb ?? {
			ascentMeters: null,
			descentMeters: null,
			highestMeters: null,
			lowestMeters: null
		}),
		estimatedSeconds: walkingSeconds,
		durationSeconds: null,
		movingSeconds: null
	};
	return {
		changed: false,
		fragment: maker.fragment,
		hike: {
			...untimed,
			title: maker.defaultTitle(template, locale),
			source: { kind: 'maker' },
			route: maker.measuredRoute,
			places: maker.waypoints,
			figures,
			analysis: maker.analysis
		}
	};
}

// Shared walks may omit every time. A trim cannot turn an untimed
// recording into a plan. Reordering or extending it can.
function keepsRecording(editor: RouteEditor, base: Candidate) {
	return (
		base.hike.kind === 'walk' &&
		!base.hike.route.some((p) => p.seconds !== undefined) &&
		editor.session?.steps.every(
			(step) => step.kind === 'trim' || step.kind === 'pause' || step.kind === 'replace'
		)
	);
}
function readyToSave(editor: RouteEditor) {
	return editor.canMakeSteps && !editor.session?.isSelectingStretch;
}
function trackTitle(line: NonNullable<RouteEditor['line']>, t?: Catalog) {
	return line.unnamed && t ? t.hike : line.title;
}
function filePlace({ unnamed, ...place }: GpxPlace, t?: Catalog): SharedPlace {
	return unnamed && t ? { ...place, name: placeKindName(place.kind, t) } : place;
}
export function edited(
	editor: RouteEditor,
	base: Candidate | null = null,
	t?: Catalog
): Candidate | null {
	const { line, source, figures, editedRoute: route, hasChanges } = editor;
	if (!line || !source || !figures || !readyToSave(editor)) return null;
	const timed = route.some((point) => point.seconds !== undefined);
	const kind = timed ? 'walk' : 'trail';
	if (source.kind === 'file') {
		const { places, notes, startsAt } = line;

		return {
			changed: hasChanges,
			trackName: line.trackName ?? null,
			trackPlaces: places.map((place) => filePlace(place)),
			hike: {
				...untimed,
				title: trackTitle(line, t),
				places: places.map((place) => filePlace(place, t)),
				notes,
				route,
				figures,
				kind,
				startsAt: timed ? startsAt : null,
				source: { kind: 'file', name: source.name, track: source.lineIndex }
			}
		};
	}
	if (!base || !hasChanges) return base;
	return editedCopy(editor, base, timed, route, figures);
}
function editedCopy(
	editor: RouteEditor,
	base: Candidate,
	timed: boolean,
	route: LibraryHike['route'],
	figures: LibraryHike['figures']
): Candidate {
	const walk = timed || keepsRecording(editor, base) === true;

	return {
		changed: true,
		hike: {
			...base.hike,
			route,
			figures,
			analysis: null,
			kind: walk ? 'walk' : 'trail',
			recorded: walk && base.hike.recorded
		}
	};
}

interface Services {
	pending: Map<string, Promise<Result<Summary>>>;
	digest: (text: string) => Promise<string>;
	now: () => Date;
	tint: () => string;
	create: (hike: LibraryHike) => Promise<Result<Summary>>;
}
export class SaveCopy {
	#id = $state<string>();
	#problem = $state<Problem | null>(null);
	#busy = $state(false);
	constructor(
		private readonly candidate: Candidate,
		private readonly services: Services
	) {}
	get id() {
		return this.#id;
	}
	get problem() {
		return this.#problem;
	}
	get busy() {
		return this.#busy || (!!this.#id && this.services.pending.has(this.#id));
	}

	async identify(signal: AbortSignal) {
		try {
			const key = await copyKey(this.candidate, this.services.digest, signal);
			if (signal.aborted) return false;
			this.#id = key;
			const saving = this.services.pending.get(key);
			if (!saving) return false;
			const result = await saving;
			if (!result.ok) this.#problem = result.problem;
			return true;
		} catch {
			if (!signal.aborted) this.#problem = 'unavailable';
			return false;
		}
	}
	async save() {
		if (this.busy) return;
		this.#busy = true;
		this.#problem = null;
		try {
			if (!this.#id && (await this.identify(new AbortController().signal))) return;
			if (!this.#id) return;
			const copy = personalCopy(
				this.candidate,
				this.#id,
				this.services.now(),
				this.services.tint()
			);
			const { pending } = this.services;
			if (pending.has(copy.id)) return;
			const saving = this.services.create(copy);
			pending.set(copy.id, saving);
			const result = await saving.finally(() => pending.delete(copy.id));
			if (!result.ok) this.#problem = result.problem;
		} catch {
			this.#problem = 'unavailable';
		} finally {
			this.#busy = false;
		}
	}
}
