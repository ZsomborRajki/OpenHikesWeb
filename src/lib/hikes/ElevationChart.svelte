<!--
	A hike’s elevation along its length. Scrubbing it, by pointer or by the
	arrow keys, reads out the height at that point and reports where on the
	ground it is, which is how the dot on the map follows.

	The scrub is this component's own state. A pointer moving across the
	chart runs the chart and the map's dot, and nothing in between.

	The profile is drawn in the hike's own color, as its line on the map is.
	With the line colored, it is drawn in the same colors over the same
	stretches, as the iOS app's chart is: a little heavier, over a faint
	casing, so the scale's yellow and black read on either scheme, and in
	bands that meet at hard edges. Between two stretches, where the map leaves
	the line in the hike's own color, so does the chart, so ground that no
	coloring reaches looks the same whatever the line is colored by. A hike's
	own color that the panel's ground would swallow, such as white on the
	light scheme, is drawn over the same casing (`tint-legibility.ts`).
-->
<script lang="ts">
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import { onDestroy } from 'svelte';
	import { useMapLayout } from '#lib/map/map-layout.svelte.ts';
	import { formatElapsed, formatPercent } from '#lib/general/formatting.ts';
	import { surfaceAt } from '#lib/routing/trail-breakdown.ts';
	import { SURFACES } from './trail-legend.ts';
	import { gradeReader } from './route-steepness.ts';
	import type { RoutePoint } from './route.ts';
	import type { TrailMeasurement } from './hike-trail.ts';
	import { boundsOf, type Coordinate } from '#lib/general/geodesy.ts';
	import { chartAxes, chartGeometry, chartPoint, distanceAtX } from './elevation-chart-geometry.ts';
	import { chartBands, type ChartBand } from './elevation-chart-shade.ts';
	import {
		profileStretch,
		sampleAt,
		type ProfileSample,
		type RouteProfile
	} from './route-profile.ts';
	import type { ShadedRun } from './shaded-run.ts';
	import { tintLegibility } from './tint-legibility.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	const units = useUnits();

	interface Props {
		photoMeters?: number | undefined;
		profile: RouteProfile;
		route?: readonly RoutePoint[];
		trail?: TrailMeasurement;
		/** The stretches the map colors the line in, which the chart colors too. None for its own color. */
		shades: readonly ShadedRun[];
		/**
		 * The profile's color wherever no stretch colors it: the hike's own,
		 * "#RRGGBB", or a token's, "var(--route-color)", for a line with none.
		 */
		color: string;
		/** What the line is, in the slider's name: a shared hike, or a trail being drawn. */
		subject?: 'hike' | 'trail';
		/** Where the scrub is on the ground, or `null` when it has ended. */
		onScrub: (coordinate: Coordinate | null) => void;
	}

	let {
		photoMeters,
		profile: whole,
		route,
		trail,
		shades,
		color,
		subject = 'hike',
		onScrub
	}: Props = $props();

	const layout = useMapLayout();
	const docked = $derived(!!route && layout.docked);
	let chartHeight = $state(0);
	let figure = $state<HTMLElement>();
	$effect(() => {
		if (!docked && figure?.contains(document.activeElement))
			document.activeElement?.scrollIntoView({ block: 'center' });
	});
	$effect(() => {
		if (route) layout.measureChart(docked ? chartHeight : 0);
	});
	onDestroy(() => {
		if (route) layout.measureChart(0);
	});
	const selection = $derived(route && layout.scene.stretch);
	const profile = $derived(
		selection ? profileStretch(whole, selection.startMeters, selection.endMeters) : whole
	);
	const gradeAt = $derived(route && gradeReader(route));

	const gradientId = $props.id();

	const HEIGHT = 132;
	/** How far one press of an arrow key moves, as a share of the hike. */
	const KEY_STEP = 0.02;

	let width = $state(0);
	let manual = $state.raw<ProfileSample | null>(null);
	const scrubbed = $derived(
		manual ??
			(photoMeters === undefined ||
			photoMeters < profile.startMeters ||
			photoMeters > profile.endMeters
				? null
				: sampleAt(profile, photoMeters))
	);

	const size = $derived({ width, height: HEIGHT });
	const length = $derived(profile.endMeters - profile.startMeters);
	const axes = $derived(chartAxes(profile, size, units.format.road));
	const geometry = $derived(width > 0 ? chartGeometry(profile, size) : null);
	const bands = $derived(chartBands(shades, profile.startMeters, profile.endMeters));
	const legibility = $derived(tintLegibility(color));
	const marker = $derived(scrubbed === null ? null : chartPoint(profile, size, scrubbed));
	const conditions = $derived.by(() => {
		if (!scrubbed || !gradeAt) return '';
		const meters = scrubbed.distanceMeters;
		const grade = gradeAt(meters);
		const slope =
			grade === null
				? t.gradeUnavailable
				: fill(t.grade, {
						percent: formatPercent(Math.abs(grade) < 0.005 ? 0 : grade, units.locale)
					});
		const surface =
			trail?.status === 'measured' ? surfaceAt(trail.analysis.surfaceRuns, meters) : undefined;
		const ground = surface
			? t[SURFACES[surface].name]
			: trail?.status === 'measuring'
				? t.readingSurface
				: t.surfaceUnavailable;
		const elapsed =
			scrubbed.seconds === undefined || scrubbed.seconds < 0
				? ''
				: fill(t.elapsed, { time: formatElapsed(scrubbed.seconds, units.locale) }) + ' · ';
		return elapsed + slope + ' · ' + ground;
	});
	function readout(width: 'long' | 'short') {
		if (!scrubbed)
			return fill(t.elevationRange, {
				low: units.format.elevation(profile.minimumMeters, width),
				high: units.format.elevation(profile.maximumMeters, width)
			});
		// A zoomed stretch can be shorter than the rounding of a route total.
		const distance = selection
			? units.format.axisDistance(scrubbed.distanceMeters, axes.miles, width)
			: units.format.roadDistance(scrubbed.distanceMeters, width);
		return `${distance} · ${units.format.elevation(scrubbed.elevationMeters, width)}`;
	}

	/** A band's color: its step of the scale, or the hike's own where nothing colors the line. */
	function bandColor({ shade }: ChartBand): string {
		return shade === null ? color : `var(--route-shade-${shade})`;
	}

	function scrubTo(distanceMeters: number): void {
		const clamped = Math.min(Math.max(distanceMeters, profile.startMeters), profile.endMeters);
		manual = sampleAt(profile, clamped);
		onScrub(manual.coordinate);
	}

	let plot = $state<HTMLDivElement>();
	let anchor = $state<number>();
	let pointer = $state<number>();
	const anchorX = $derived(
		anchor === undefined ? undefined : chartPoint(profile, size, sampleAt(profile, anchor)).x
	);
	const zoomable = $derived(!!route && length > 1);
	function reset() {
		endScrub();
		layout.scene.selectStretch();
		plot?.focus();
	}
	function select() {
		const from = anchor;
		const to = scrubbed?.distanceMeters;
		anchor = undefined;
		const dragging = pointer !== undefined;
		pointer = undefined;
		if (
			from === undefined ||
			to === undefined ||
			Math.abs(from - to) < Math.max(1, (dragging ? 6 * length : 0) / width)
		)
			return;
		const part = profileStretch(profile, from, to);
		const bounds = boundsOf(part.samples.map((sample) => sample.coordinate));
		if (!bounds) return;
		manual = null;
		layout.scene.selectStretch({
			bounds,
			startMeters: part.startMeters,
			endMeters: part.endMeters
		});
	}

	function endScrub(): void {
		anchor = undefined;
		pointer = undefined;
		manual = null;
		onScrub(null);
	}

	type Press = PointerEvent & { currentTarget: HTMLElement };
	function scrubToPointer(event: Press): void {
		if (!event.isPrimary || (anchor !== undefined && pointer === undefined)) return;
		const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
		scrubTo(distanceAtX(profile, size, x));
	}

	function start(event: Press) {
		if (!event.isPrimary || event.button !== 0) return;
		anchor = undefined;
		scrubToPointer(event);
		if (zoomable) {
			event.currentTarget.focus({ preventScroll: true });
			event.currentTarget.setPointerCapture(event.pointerId);
			pointer = event.pointerId;
			anchor = scrubbed?.distanceMeters;
		}
	}

	function selectionKey(event: KeyboardEvent, from: number) {
		if (event.key === 'Escape') {
			if (anchor !== undefined) endScrub();
			else if (selection) reset();
			return true;
		}
		if (!zoomable || event.key !== 'Enter') return false;
		event.preventDefault();
		if (anchor !== undefined) select();
		else {
			scrubTo(from);
			anchor = from;
		}
		return true;
	}
	function scrubByKey(event: KeyboardEvent): void {
		const from = scrubbed?.distanceMeters ?? profile.startMeters;
		if (selectionKey(event, from)) return;
		const step = length * KEY_STEP;
		// The keys a slider answers to: up is further along, as right is.
		const destinations: Record<string, number> = {
			ArrowRight: from + step,
			ArrowUp: from + step,
			ArrowLeft: from - step,
			ArrowDown: from - step,
			Home: profile.startMeters,
			End: profile.endMeters
		};
		const destination = destinations[event.key];
		if (destination === undefined) return;
		event.preventDefault();
		if (zoomable && event.shiftKey) anchor ??= from;
		scrubTo(destination);
	}
</script>

<figure
	bind:this={figure}
	style:--plot-height="{HEIGHT}px"
	class={['chart', { docked }]}
	bind:offsetHeight={chartHeight}
>
	<figcaption>
		<span class="caption">{t.elevation}</span>
		<span class="readout">
			{readout('short')}{#if conditions}
				· {conditions}{/if}
		</span>
		{#if zoomable || selection}
			<span class="caption" id="{gradientId}-help">
				{anchor !== undefined && pointer === undefined ? t.zoomKeys : t.zoomGesture}
			</span>
			{#if selection}
				<button type="button" onclick={reset}>{t.resetZoom}</button>
			{/if}
		{/if}
	</figcaption>
	<div
		class="plot"
		bind:clientWidth={width}
		role="slider"
		tabindex="0"
		aria-label={subject === 'trail' ? t.chartTrail : t.chartHike}
		bind:this={plot}
		aria-describedby={zoomable || selection ? gradientId + '-help' : undefined}
		aria-valuemin={Math.round(profile.startMeters)}
		aria-valuemax={Math.round(profile.endMeters)}
		aria-valuenow={Math.round(scrubbed?.distanceMeters ?? profile.startMeters)}
		aria-valuetext={readout('long') + (conditions ? ' · ' + conditions : '')}
		onpointerdown={start}
		onpointerup={(event) => {
			if (pointer === event.pointerId) {
				scrubToPointer(event);
				select();
			}
		}}
		onpointercancel={endScrub}
		onlostpointercapture={(event) => {
			if (pointer === event.pointerId) endScrub();
		}}
		onpointermove={scrubToPointer}
		onpointerleave={(event) => {
			if (anchor === undefined && event.pointerType !== 'touch') endScrub();
		}}
		onkeydown={scrubByKey}
		onblur={endScrub}
	>
		<svg {width} height={HEIGHT} aria-hidden="true">
			{#each axes.heights as tick (tick.meters)}
				<line class="grid" x1="0" x2={width} y1={tick.y} y2={tick.y} />
				<text x="-8" y={tick.y} text-anchor="end" dominant-baseline="middle">
					{units.format.elevation(tick.meters)}
				</text>
			{/each}
			{#each axes.distances as tick (tick.meters)}
				<line class="grid" y1="0" y2={HEIGHT} x1={tick.x} x2={tick.x} />
				<text x={tick.x} y={HEIGHT + 18} text-anchor="end">
					{units.format.axisDistance(tick.meters, axes.miles)}
				</text>
			{/each}
			{#if geometry && bands.length > 0}
				<defs>
					<!-- Two stops a band, so neighbors change color on a line and do not blend. -->
					<linearGradient
						id={gradientId}
						gradientUnits="userSpaceOnUse"
						x1="0"
						y1="0"
						x2={width}
						y2="0"
					>
						{#each bands as band, index (index)}
							<stop offset={band.start} style:stop-color={bandColor(band)} />
							<stop offset={band.end} style:stop-color={bandColor(band)} />
						{/each}
					</linearGradient>
				</defs>
				<path class="shaded-area" d={geometry.area} fill="url(#{gradientId})" />
				<path class="casing" d={geometry.line} />
				<path class="shaded-line" d={geometry.line} stroke="url(#{gradientId})" />
			{:else if geometry}
				<path class="area" d={geometry.area} style:fill={color} />
				{#if legibility.isFaintOnLight || legibility.isFaintOnDark}
					<path
						class={[
							'casing plain-casing',
							{
								'faint-on-light': legibility.isFaintOnLight,
								'faint-on-dark': legibility.isFaintOnDark
							}
						]}
						d={geometry.line}
					/>
				{/if}
				<path class="line" d={geometry.line} style:stroke={color} />
			{/if}
			{#if marker && anchorX !== undefined}
				<rect
					class="selection"
					x={Math.min(anchorX, marker.x)}
					y="0"
					width={Math.abs(anchorX - marker.x)}
					height={HEIGHT}
				/>
			{/if}
			{#if marker}
				<line class="rule" x1={marker.x} y1="0" x2={marker.x} y2={HEIGHT} />
				<circle class="dot" cx={marker.x} cy={marker.y} r="5" />
			{/if}
		</svg>
	</div>
</figure>

<style>
	.chart {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		min-width: 0;
		gap: var(--space-2);
		margin: 0;
		padding: var(--space-3) var(--space-4) var(--space-4);
		border-radius: var(--radius-group);
		background: var(--group);
	}

	.docked {
		position: fixed;
		inset: auto var(--panel-margin) var(--panel-margin) var(--map-left);
		background: var(--material);
		backdrop-filter: var(--material-blur);
		box-shadow: var(--shadow);

		/* Reserve both caption lines even when the idle readout fits on one.
		   Large text can scroll with the plot without changing map insets. */
		font: var(--text-subheadline);
		--caption-height: calc(1lh + var(--space-1) + var(--tap-target-compact));

		height: calc(
			var(--space-3) + var(--caption-height) + var(--space-2) + var(--plot-height) +
				var(--space-5) + var(--space-4)
		);
		max-height: 50%;
		overflow: auto;
	}

	.selection {
		fill: var(--accent);
		fill-opacity: 0.22;
		stroke: var(--accent);
	}

	button {
		color: var(--accent);
		font: var(--text-subheadline-strong);
		min-height: var(--tap-target-compact);
		padding-inline: var(--space-2);
		background: var(--fill);
		border-radius: var(--radius-control);
	}

	figcaption {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-1) var(--space-3);
	}

	.docked figcaption {
		min-height: var(--caption-height);
		align-content: center;
	}

	.caption {
		color: var(--secondary-label);
		font: var(--text-caption);
	}

	.readout {
		font: var(--text-subheadline);
		font-variant-numeric: tabular-nums;
	}

	text {
		fill: var(--secondary-label);
		font: var(--text-caption);
	}

	.grid {
		stroke: var(--separator);
	}

	.plot {
		margin-left: var(--axis-width);
		margin-bottom: var(--space-5);
		border-radius: var(--space-1);
		cursor: crosshair;
		user-select: none;

		/* A drag across the chart is a scrub, not a scroll of the panel. */
		touch-action: none;
	}

	svg {
		display: block;
		width: 100%;
		overflow: visible;
	}

	.area {
		opacity: 0.18;
	}

	.line {
		fill: none;
		stroke-linejoin: round;
		stroke-width: 2px;
	}

	/* Each stretch's own color, faint, so the line over it is what is read. */
	.shaded-area {
		fill-opacity: 0.3;
	}

	.casing,
	.shaded-line {
		fill: none;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.casing {
		stroke: var(--label);
		stroke-opacity: 0.3;
		stroke-width: 4.5px;
	}

	.shaded-line {
		stroke-width: 2.5px;
	}

	/* Under the hike's own color only on the scheme whose ground would swallow it. */
	.plain-casing {
		display: none;
	}

	.faint-on-light {
		display: inline;
	}

	@media (prefers-color-scheme: dark) {
		.faint-on-light {
			display: none;
		}

		.faint-on-dark {
			display: inline;
		}
	}

	.rule {
		stroke: var(--secondary-label);
		stroke-width: 1px;
	}

	.dot {
		fill: var(--accent);
		stroke: var(--group);
		stroke-width: 2px;
	}
</style>
