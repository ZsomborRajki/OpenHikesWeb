<script lang="ts">
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { onMount } from 'svelte';

	import {
		locationBounds,
		mapScale,
		trailBounds,
		type Locate,
		type PositionFix
	} from './map-controls.ts';
	import type { MapScene } from './map-scene.svelte.ts';
	import type { Insets, MapCamera, MapSurface } from './map-surface.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';

	const language = useLanguage();
	const t = $derived(language.text);
	const units = useUnits();

	interface Props {
		scene: MapScene;
		surface: MapSurface;
		locate: Locate;
		insets: Insets;
		covered: boolean;
		shortMap: boolean;
	}
	let { scene, surface, locate, insets, shortMap, covered }: Props = $props();
	let camera = $state.raw<MapCamera>();
	let finding = $state(false);
	const messages = $derived({
		denied: t.mapPermission,
		unavailable: t.mapLocationFailed,
		outside: t.mapLocationBounds
	});
	let problem = $state<keyof typeof messages>();
	let fix = $state.raw<PositionFix>();
	let locationButton = $state<HTMLButtonElement>();
	const point = $derived(camera && fix ? camera.project(fix) : undefined);
	const accuracy = $derived(fix && units.format.distance(fix.accuracy));
	const scale = $derived(camera && mapScale(camera.metersPerPixel, units.format.road));
	// Only format a label when the rounded distance changes, even during a pan.
	const meters = $derived(scale?.meters);
	const spokenAccuracy = $derived(fix && units.format.distance(fix.accuracy, 'long'));
	const spokenScale = $derived(meters === undefined ? '' : units.format.distance(meters, 'long'));
	const scaleLabel = $derived(meters === undefined ? '' : units.format.distance(meters));
	const hasTrail = $derived(
		scene.content.markers.some((marker) => !marker.action) || scene.content.lines.length > 0
	);
	let mounted = false;
	onMount(() => {
		mounted = true;
		surface.routes?.listen((routes, at) => {
			// Edits can include an unsaved file. Keep their map dedicated to editing.
			if (!scene.content.dragOrigin) scene.showRoutes({ routes, at });
		});
		const stop = surface.observeCamera((value) => {
			camera = value;
			scene.setCamera(value);
		});
		return () => {
			mounted = false;
			scene.setCamera(undefined);
			stop();
		};
	});

	function fit(): void {
		if (scene.stretch) {
			scene.selectStretch();
			return;
		}
		const bounds = trailBounds(scene.content);
		if (bounds) surface.frame(bounds);
	}

	async function locateOnce(): Promise<void> {
		if (finding) return;
		finding = true;
		problem = undefined;
		fix = undefined;
		const answer = await locate();
		if (!mounted) return;
		finding = false;
		if (typeof answer === 'string') {
			problem = answer;
			return;
		}
		const bounds = locationBounds(answer);
		if (bounds === null) {
			problem = 'outside';
			return;
		}
		fix = answer;
		surface.frame(bounds);
	}

	function dismiss(): void {
		problem = undefined;
		locationButton?.focus();
	}
</script>

{#if camera && point && fix && accuracy}
	<div
		class="location"
		role="img"
		aria-label={fill(t.locationAccuracy, { distance: spokenAccuracy ?? '' })}
		style:left="{point.x}px"
		style:top="{point.y}px"
		style:--diameter="{(2 * fix.accuracy) / camera.metersPerPixel}px"
	>
		<span class="glass">{fill(t.accuracyLabel, { distance: accuracy })}</span>
	</div>
{/if}
<div
	class="controls"
	hidden={covered}
	style:left="{insets.left}px"
	style:bottom="{insets.bottom}px"
>
	<div class={['buttons', { short: shortMap }]} role="group" aria-label={t.mapControls}>
		<div class="glass">
			<button
				type="button"
				aria-label={t.zoomIn}
				title={t.zoomIn}
				onclick={() => surface.zoomBy(1)}
			>
				<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16M12 4v16" /></svg>
			</button>
			<button
				type="button"
				aria-label={t.zoomOut}
				title={t.zoomOut}
				onclick={() => surface.zoomBy(-1)}
			>
				<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16" /></svg>
			</button>
		</div>
		<div class="glass">
			<button
				type="button"
				aria-label={t.myLocation}
				title={t.myLocation}
				aria-disabled={finding}
				bind:this={locationButton}
				onclick={() => void locateOnce()}
			>
				<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M21 3 3 11l8 2 2 8Z" /></svg>
			</button>
			<button
				type="button"
				aria-label={t.fitTrail}
				title={t.fitTrail}
				disabled={!hasTrail}
				onclick={fit}
			>
				<svg aria-hidden="true" viewBox="0 0 24 24">
					<path d="M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M6 15l4-6 3 4 2-2 3 4" />
				</svg>
			</button>
		</div>
	</div>
	<button
		class="modes glass"
		type="button"
		aria-label={t.mapModes}
		title={t.mapModes}
		aria-haspopup="dialog"
		onclick={(event) => {
			event.currentTarget.focus({ preventScroll: true });
			scene.showRoutes({ layer: surface.routes });
		}}
	>
		<svg aria-hidden="true" viewBox="0 0 24 24">
			<path d="M2 7 12 2l10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5" />
		</svg>
	</button>
	{#if scale}
		<div class="scale glass" role="img" aria-label={fill(t.mapScale, { distance: spokenScale })}>
			{scaleLabel}
			<div class="bar" style:width="{scale.pixels}px"></div>
		</div>
	{/if}
	<div aria-live="polite">
		{#if finding}
			<p class="notice glass">{t.findingLocation}</p>
		{:else if problem}
			<div class="notice glass">
				<p role="alert">
					{messages[problem]}
				</p>
				<button type="button" onclick={dismiss}>{t.dismiss}</button>
			</div>
		{:else if accuracy}
			<span class="announcement">{fill(t.locationShown, { distance: spokenAccuracy ?? '' })}</span>
		{/if}
	</div>
</div>

<style>
	.controls {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.glass {
		background: var(--material);
		backdrop-filter: var(--material-blur);
		box-shadow: var(--shadow);
		border-radius: var(--radius-group);
	}

	.buttons {
		position: absolute;
		bottom: var(--space-3);
		right: var(--space-3);
		display: grid;
		gap: var(--space-3);
	}

	.buttons.short {
		grid-auto-flow: column;
	}

	button {
		min-height: var(--tap-target);
		pointer-events: auto;
		touch-action: manipulation;
	}

	.modes,
	.buttons button {
		display: grid;
		place-items: center;
		width: var(--tap-target);
		border-radius: var(--radius-group);
	}

	svg {
		width: var(--space-6);
		height: var(--space-6);
		stroke: currentcolor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
		fill: none;
	}

	.modes {
		position: absolute;
		bottom: calc(var(--tap-target) + var(--space-2));
		left: var(--space-3);
	}

	.scale,
	.notice {
		position: absolute;
		left: var(--space-3);
	}

	.scale,
	.location span {
		padding: var(--space-1) var(--space-2);
		font: var(--text-caption);
		text-align: center;
		border-radius: var(--radius-control);
	}

	.scale {
		bottom: var(--space-3);
	}

	.bar {
		margin: auto;
		height: var(--space-1);
		border: var(--map-rule) solid currentcolor;
		border-top: none;
	}

	.notice {
		bottom: calc(var(--tap-target) + var(--space-2));
		right: calc(var(--map-control-width) + var(--space-3));
		padding: var(--space-3);
		font: var(--text-subheadline);
		pointer-events: auto;
		max-width: var(--panel-width);
		max-height: calc(100% - 2 * var(--tap-target) - var(--space-4));
		overflow: auto;
	}

	.notice button {
		font: var(--text-subheadline-strong);
		padding-inline: var(--space-2);
		border-radius: var(--radius-control);
	}

	.buttons button + button {
		border-top: var(--map-rule) solid var(--separator);
		border-top-left-radius: 0;
		border-top-right-radius: 0;
	}

	:where(button):hover:enabled {
		background: var(--fill);
	}

	:where(button):active:enabled {
		background: var(--fill-pressed);
	}

	:where(button):disabled,
	:where(button)[aria-disabled='true'] {
		color: var(--secondary-label);
	}

	.location,
	.location::before,
	.location span {
		position: absolute;
		pointer-events: none;
	}

	.location {
		width: var(--space-4);
		height: var(--space-4);
		background: var(--map-location);
		border: var(--map-dot-edge) solid var(--pin-edge);
		border-radius: 50%;
		box-shadow: var(--pin-shadow);
		transform: translate(-50%, -50%);
	}

	.location::before {
		content: '';
		width: var(--diameter);
		height: var(--diameter);
		background: var(--map-accuracy);
		border: var(--map-rule) solid var(--map-location);
		border-radius: 50%;
		left: 50%;
		top: 50%;
		transform: translate(-50%, -50%);
	}

	.location span {
		top: var(--space-5);
		left: 50%;
		transform: translateX(-50%);
		white-space: nowrap;
	}

	.announcement {
		position: absolute;
		clip-path: inset(50%);
	}
</style>
