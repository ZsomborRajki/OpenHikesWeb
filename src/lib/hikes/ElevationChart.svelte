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
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import type { Coordinate } from '#lib/general/geodesy.ts';
	import { chartAxes, chartGeometry, chartPoint, distanceAtX } from './elevation-chart-geometry.ts';
	import { chartBands, type ChartBand } from './elevation-chart-shade.ts';
	import { sampleAt, type ProfileSample, type RouteProfile } from './route-profile.ts';
	import type { ShadedRun } from './shaded-run.ts';
	import { tintLegibility } from './tint-legibility.ts';

	const units = useUnits();

	interface Props {
		photoMeters?: number | undefined;
		profile: RouteProfile;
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

	let { photoMeters, profile, shades, color, subject = 'hike', onScrub }: Props = $props();

	const gradientId = $props.id();

	const HEIGHT = 132;
	/** How far one press of an arrow key moves, as a share of the hike. */
	const KEY_STEP = 0.02;

	let width = $state(0);
	let manual = $state.raw<ProfileSample | null>(null);
	const scrubbed = $derived(
		manual ?? (photoMeters === undefined ? null : sampleAt(profile, photoMeters))
	);

	const size = $derived({ width, height: HEIGHT });
	const length = $derived(profile.endMeters - profile.startMeters);
	const axes = $derived(chartAxes(profile, size, units.format.road));
	const geometry = $derived(width > 0 ? chartGeometry(profile, size) : null);
	const bands = $derived(chartBands(shades, profile.startMeters, profile.endMeters));
	const legibility = $derived(tintLegibility(color));
	const marker = $derived(scrubbed === null ? null : chartPoint(profile, size, scrubbed));
	function readout(width: 'long' | 'short') {
		return scrubbed === null
			? `${units.format.elevation(profile.minimumMeters, width)} to ${units.format.elevation(profile.maximumMeters, width)}`
			: `${units.format.roadDistance(scrubbed.distanceMeters - profile.startMeters, width)} · ${units.format.elevation(scrubbed.elevationMeters, width)}`;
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

	function endScrub(): void {
		manual = null;
		onScrub(null);
	}

	function scrubToPointer(event: PointerEvent & { currentTarget: HTMLElement }): void {
		const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
		scrubTo(distanceAtX(profile, size, x));
	}

	function scrubByKey(event: KeyboardEvent): void {
		const from = scrubbed?.distanceMeters ?? profile.startMeters;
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
		scrubTo(destination);
	}
</script>

<figure class="chart">
	<figcaption>
		<span class="caption">Elevation</span>
		<span class="readout">{readout('short')}</span>
	</figcaption>
	<div
		class="plot"
		bind:clientWidth={width}
		role="slider"
		tabindex="0"
		aria-label="Position along the {subject}"
		aria-valuemin={0}
		aria-valuemax={Math.round(length)}
		aria-valuenow={Math.round(
			(scrubbed?.distanceMeters ?? profile.startMeters) - profile.startMeters
		)}
		aria-valuetext={readout('long')}
		onpointerdown={scrubToPointer}
		onpointermove={scrubToPointer}
		onpointerleave={endScrub}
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
						class="casing plain-casing"
						class:faint-on-light={legibility.isFaintOnLight}
						class:faint-on-dark={legibility.isFaintOnDark}
						d={geometry.line}
					/>
				{/if}
				<path class="line" d={geometry.line} style:stroke={color} />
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

	figcaption {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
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
