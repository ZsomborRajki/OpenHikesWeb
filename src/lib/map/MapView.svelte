<!--
	The map on the page. It starts a map surface once, keeps it showing what
	the scene describes, and takes it down with the page.

	Nothing here reads the scene. `syncScene` does, in effects of its own, so
	a change to the map never runs this component again.
-->
<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import { onMount } from 'svelte';
	import MapControls from './MapControls.svelte';
	import type { Locate } from './map-controls.ts';
	import type { MapScene } from './map-scene.svelte.ts';
	import type { Insets, MapSurface, MapSurfaceFactory } from './map-surface.ts';
	import { syncScene } from './scene-sync.svelte.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	interface Props {
		dark: boolean;
		scene: MapScene;
		locate: Locate;
		covered: boolean;
		shortMap: boolean;
		createSurface: MapSurfaceFactory;
		/** The edges of the map that the panel covers. */
		insets: Insets;
	}

	let { dark, locate, shortMap, covered, scene, createSurface, insets }: Props = $props();

	let container = $state<HTMLDivElement>();
	let ready = $state.raw<MapSurface>();
	const units = useUnits();
	$effect(() => {
		ready?.setDark?.(dark);
	});
	$effect(() => {
		ready?.setLanguage?.(language.locale, t);
	});
	const feet = $derived(units.format.road !== 'metric');
	$effect(() => {
		ready?.setElevationFeet?.(feet);
	});
	// Leave the buttons clear of a framed line and the keyboard's markers.
	const columnWidth = 56;
	const controlWidth = $derived(shortMap ? 2 * columnWidth : columnWidth);
	const clear = $derived({ ...insets, right: insets.right + controlWidth });
	let failed = $state(false);

	onMount(() => {
		if (container === undefined) return;
		let unmounted = false;
		let tearDown: (() => void) | null = null;

		createSurface(container).then(
			(surface) => {
				if (unmounted) {
					surface.destroy();
					return;
				}
				// Measure translated credits before syncScene positions the opening camera.
				surface.setLanguage?.(language.locale, t);
				ready = surface;
				const stopSync = syncScene(scene, surface, () => clear);
				tearDown = () => {
					stopSync();
					surface.destroy();
				};
			},
			() => {
				failed = true;
			}
		);

		return () => {
			unmounted = true;
			tearDown?.();
		};
	});
</script>

<section class="map" aria-label={t.map} style:--map-control-width="{controlWidth}px">
	<div data-dark-map={dark} class="surface" bind:this={container}></div>
	{#if ready}
		<MapControls {shortMap} surface={ready} {scene} {locate} {insets} {covered} />
	{/if}
	{#if failed}
		<p class="failure" role="alert">
			{t.mapLoadFailed}
		</p>
	{/if}
</section>

<style>
	.map,
	.surface {
		position: absolute;
		inset: 0;
	}

	/* The stroke preview belongs above pins but below the controls and panel. */
	.surface {
		isolation: isolate;
	}

	/* A tab stop must never scroll the map independently of its camera. */
	.surface:global(.maplibregl-map),
	.surface :global(.sketch-map) {
		overflow: clip;
	}

	.surface :global(button[aria-haspopup='dialog']) {
		display: grid;
		place-items: center;
		width: var(--tap-target-compact);
		height: var(--tap-target-compact);
		background: var(--pin-edge);
		pointer-events: auto;
		cursor: pointer;
	}

	.surface :global(button[aria-haspopup='dialog'] img) {
		width: var(--space-5);
		height: var(--space-5);
		pointer-events: none;
	}

	/* A stop put down on a place must still take a drag. */
	.surface :global(button[data-stop-id]),
	.surface :global(button[aria-haspopup='dialog']:focus-visible) {
		z-index: 1;
	}

	.surface :global(button[aria-haspopup='dialog']:not(:has(img))) {
		background: var(--map-route-color);
		color: var(--map-on-route-color);
		font: var(--text-subheadline-strong);
	}

	.surface :global(button[aria-haspopup='dialog'][aria-current='true']) {
		z-index: 2;
		outline: var(--map-dot-edge) solid var(--map-emphasis);
	}

	.failure {
		position: absolute;
		top: var(--space-4);
		right: var(--space-4);
		max-width: 280px;
		padding: var(--space-3) var(--space-4);
		border-radius: var(--radius-group);
		background: var(--material);
		box-shadow: var(--shadow);
		font: var(--text-subheadline);
		backdrop-filter: var(--material-blur);
	}
</style>
