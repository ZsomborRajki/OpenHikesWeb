<!--
	Edit Route's trimmer: the line's heights from start to finish, a handle
	on either end of what is kept, as Photos trims a video, and under it the
	strip of what that leaves. The iOS app's RouteTrimChart and
	RouteTrimFigures (RouteTrimChart.swift, RouteTrimDetails.swift).

	Each handle is a slider, named for its end, or for the stretch's while a
	stretch is picked out, when its color turns to the orange the map draws
	the stretch in and nothing is dimmed: the handles cut nothing then. An
	arrow key moves it a fiftieth of the line, a page a tenth, and Home and
	End to the ends, each press a cut made.

	A drag is this component's own until it is let go: the handle, the
	dimming and the strip follow the pointer here, and the cut is made once,
	where the pointer let go, as AGENTS.md has state that changes with every
	pointer event kept in the leaf that draws it. A handle moves as far as the
	pointer does, never jumping to it, and can be taken a little way past its
	own edge. It says so as it starts to move, which gives up a way still
	being found, as moving it does; and a drag on a line a step has since
	redrawn is dropped, since it measured the line that was.
-->
<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { formatDuration } from '#lib/general/formatting.ts';
	import type { RouteProfile } from '#lib/hikes/route-profile.ts';
	import { movingCut, type EditSession } from './edit-session.ts';
	import { cutFigures, type DistanceBasis } from './edited-figures.ts';
	import type { CutHandle } from './route-trim.ts';
	import {
		cutX,
		draggedMeters,
		HANDLE_CORNER,
		HANDLE_REACH,
		HANDLE_WIDTH,
		keyedMeters,
		silhouette
	} from './trim-chart-geometry.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';

	const language = useLanguage();
	const t = $derived(language.text);
	const units = useUnits();

	interface Props {
		session: EditSession;
		/** The heights along the line the handles stand on, or `null` for a line with none. */
		profile: RouteProfile | null;
		/** What the strip measures the hike's distance against. */
		basis: DistanceBasis;
		/** The line's own color, "#RRGGBB", or a token's, "var(--route-color)". */
		color: string;
		/** A cut moved to `meters` along the line, by a drag let go or by a key. */
		onMove: (handle: CutHandle, meters: number) => void;
		/** A handle taken in hand, as it starts to move. */
		onTake: () => void;
	}

	let { session, profile, basis, color, onMove, onTake }: Props = $props();

	const id = $props.id();

	/** The app's chart is 96 points tall (RouteTrimChart.swift:26). */
	const HEIGHT = 96;
	/** The rails along the top and bottom of what is kept (RouteTrimChart.swift:118). */
	const RAIL = 3;

	/**
	 * A handle under a pointer: the line it measures, where its cut and the
	 * pointer were when it was taken, where the pointer is, and whether it
	 * has moved yet.
	 */
	interface Drag {
		readonly handle: CutHandle;
		readonly pointerId: number;
		readonly session: EditSession;
		readonly originMeters: number;
		readonly originX: number;
		readonly meters: number;
		readonly hasMoved: boolean;
	}

	let width = $state(0);
	// Raw, and replaced rather than changed: the line it holds is compared with the session's own.
	let drag = $state.raw<Drag | null>(null);
	const handles = $state<Partial<Record<CutHandle, HTMLElement>>>({});

	/** A drag on the line on show: none once a step has redrawn the line under it. */
	const held = $derived(drag?.session === session ? drag : null);
	/** The edit as the chart shows it: with the cut under the pointer where the pointer has it. */
	const shown = $derived(held === null ? session : movingCut(session, held.handle, held.meters));
	const total = $derived(session.line.totalMeters);
	const isStretch = $derived(session.isSelectingStretch);
	const accent = $derived(isStretch ? 'var(--stretch-color)' : color);
	const startX = $derived(cutX(shown.startMeters, total, width));
	const endX = $derived(cutX(shown.endMeters, total, width));
	const outline = $derived(width > 0 ? silhouette(profile, total, width, HEIGHT) : '');
	const strip = $derived(cutFigures(shown, basis));

	/** Puts the keyboard on the handle at `handle`. */
	export function focusHandle(handle: CutHandle): void {
		handles[handle]?.focus();
	}

	function label(handle: CutHandle): string {
		if (isStretch) return handle === 'start' ? t.startStretch : t.endStretch;
		return handle === 'start' ? t.startRoute : t.endRoute;
	}

	function metersOf(handle: CutHandle): number {
		return handle === 'start' ? shown.startMeters : shown.endMeters;
	}

	function take(handle: CutHandle, event: PointerEvent & { currentTarget: HTMLElement }): void {
		if (event.button !== 0 || drag !== null) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		const meters = handle === 'start' ? session.startMeters : session.endMeters;
		drag = {
			handle,
			pointerId: event.pointerId,
			session,
			originMeters: meters,
			originX: event.clientX,
			meters,
			hasMoved: false
		};
	}

	function follow(event: PointerEvent): void {
		if (drag?.pointerId !== event.pointerId) return;
		const meters = draggedMeters(drag.originMeters, event.clientX - drag.originX, total, width);
		const isTaken = !drag.hasMoved && meters !== drag.originMeters;
		drag = { ...drag, meters, hasMoved: drag.hasMoved || isTaken };
		if (isTaken) onTake();
	}

	/** The cut made where the pointer let go, once, on the line it was taken on. */
	function letGo(event: PointerEvent): void {
		if (drag?.pointerId !== event.pointerId) return;
		const { handle, meters, originMeters } = drag;
		const isOnLine = held !== null;
		drag = null;
		if (isOnLine && meters !== originMeters) onMove(handle, meters);
	}

	export function cancelDrag(): boolean {
		if (drag === null) return false;
		drag = null;
		return true;
	}

	function cancel(event: PointerEvent): void {
		if (drag?.pointerId === event.pointerId) drag = null;
	}

	function moveByKey(handle: CutHandle, event: KeyboardEvent): void {
		const meters = keyedMeters(event.key, metersOf(handle), total);
		if (meters === null || drag !== null) return;
		event.preventDefault();
		onMove(handle, meters);
	}
</script>

<div class="trim">
	<div
		class="chart"
		bind:clientWidth={width}
		style:--accent-color={accent}
		style:--handle-width="{HANDLE_WIDTH}px"
		style:--handle-reach="{HANDLE_REACH}px"
		style:--handle-corner="{HANDLE_CORNER}px"
	>
		<svg {width} height={HEIGHT} aria-hidden="true">
			<path class="silhouette" d={outline} style:fill={color} />
			{#if !isStretch}
				<rect class="dim" x="0" y="0" width={Math.max(startX, 0)} height={HEIGHT} />
				<rect class="dim" x={endX} y="0" width={Math.max(width - endX, 0)} height={HEIGHT} />
			{/if}
			<rect class="rail" x={startX} y="0" width={Math.max(endX - startX, 0)} height={RAIL} />
			<rect
				class="rail"
				x={startX}
				y={HEIGHT - RAIL}
				width={Math.max(endX - startX, 0)}
				height={RAIL}
			/>
		</svg>
		{#each ['start', 'end'] as const as handle (handle)}
			<div
				bind:this={handles[handle]}
				id="{id}-{handle}"
				class="handle {handle}"
				style:left="{handle === 'start' ? startX : endX}px"
				role="slider"
				tabindex="0"
				aria-label={label(handle)}
				aria-valuemin={0}
				aria-valuemax={Math.round(total)}
				aria-valuenow={Math.round(metersOf(handle))}
				aria-valuetext={units.format.distance(metersOf(handle), 'long')}
				onpointerdown={(event) => {
					take(handle, event);
				}}
				onpointermove={follow}
				onpointerup={letGo}
				onpointercancel={cancel}
				onkeydown={(event) => {
					moveByKey(handle, event);
				}}
			>
				<span class="grip">
					{#if handle === 'start'}
						<ChevronLeft size={16} strokeWidth={3} aria-hidden="true" />
					{:else}
						<ChevronRight size={16} strokeWidth={3} aria-hidden="true" />
					{/if}
				</span>
			</div>
		{/each}
	</div>

	<dl class="strip">
		<div>
			<dt>{strip.isStretch ? t.stretch : t.distance}</dt>
			<dd>{units.format.distance(strip.isStretch ? strip.keptMeters : strip.distanceMeters)}</dd>
		</div>
		{#if strip.durationSeconds !== null}
			<div>
				<dt>{t.duration}</dt>
				<dd>{formatDuration(strip.durationSeconds, units.locale)}</dd>
			</div>
		{/if}
		{#if !strip.isStretch}
			<div>
				<dt>{t.removed}</dt>
				<dd>{units.format.distance(strip.removedMeters)}</dd>
			</div>
		{/if}
	</dl>
</div>

<style>
	.trim {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-3) var(--space-4);
		border-radius: var(--radius-group);
		background: var(--group);
	}

	.chart {
		position: relative;

		/* A drag on a handle is the handle's, not the panel's to scroll. */
		touch-action: pan-y;
	}

	svg {
		display: block;
		overflow: visible;
	}

	.silhouette {
		opacity: 0.35;
	}

	.dim {
		fill: var(--trim-dim);
	}

	.rail {
		fill: var(--accent-color);
	}

	/*
	 * A handle: the app's width and the chart's height, its outer corners
	 * rounded, beside its cut. Taken hold of a reach past its edge either
	 * side. The measures are `trim-chart-geometry.ts`'s, which places the cuts.
	 */
	.handle {
		position: absolute;
		top: 0;
		bottom: 0;
		width: calc(var(--handle-width) + 2 * var(--handle-reach));
		padding: 0 var(--handle-reach);
		cursor: ew-resize;
		touch-action: none;
	}

	.start {
		transform: translateX(calc(-100% + var(--handle-reach)));
	}

	.end {
		z-index: 1;
		transform: translateX(calc(-1 * var(--handle-reach)));
	}

	.grip {
		display: grid;
		place-items: center;
		height: 100%;
		background: var(--accent-color);
		color: var(--on-handle);
	}

	.start .grip {
		border-radius: var(--handle-corner) 0 0 var(--handle-corner);
	}

	.end .grip {
		border-radius: 0 var(--handle-corner) var(--handle-corner) 0;
	}

	/* The ring round the handle drawn, not round the reach it is taken hold of by. */
	.handle:focus-visible {
		outline: none;
	}

	.handle:focus-visible .grip {
		outline: 3px solid var(--accent);
		outline-offset: 2px;
	}

	.strip {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-6);
		padding: 0 var(--space-1);
	}

	.strip div {
		display: grid;
		gap: 2px;
	}

	dt {
		color: var(--secondary-label);
		font: var(--text-caption);
	}

	dd {
		font: var(--text-headline);
		font-variant-numeric: tabular-nums;
	}
</style>
