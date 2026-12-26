<!--
	The app's one window: the map edge to edge, and the panel over it.

	The only place that measures the window. The layout rule is
	`panelLayout`, and everything that depends on the shape of the window is
	handed the answer.
-->
<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { untrack, type Snippet } from 'svelte';
	import { MAP_STYLES } from '#lib/map/map-style.ts';
	import type { Locate } from '#lib/map/map-controls.ts';
	import type { MapScene } from '#lib/map/map-scene.svelte.ts';
	import type { MapSurfaceFactory } from '#lib/map/map-surface.ts';
	import MapView from '#lib/map/MapView.svelte';
	import { provideMapLayout } from '#lib/map/map-layout.svelte.ts';
	import { provideCompanion } from './companion.svelte.ts';
	import UnitPicker from './UnitPicker.svelte';
	import Panel from './Panel.svelte';
	import { mapInsets, PANEL_MARGIN, PANEL_WIDTH, panelLayout } from './panel-layout.ts';
	import type { Detent } from './sheet-detents.ts';

	interface Props {
		scene: MapScene;
		locate: Locate;
		createMapSurface: MapSurfaceFactory;
		/** Names the screen in the panel; see `Panel`. */
		screenKey: string;
		children: Snippet;
	}

	let { locate, scene, createMapSurface, screenKey, children }: Props = $props();

	const prefersDark = new MediaQuery('prefers-color-scheme: dark');
	$effect.pre(() => scene.setDeviceDark(prefersDark.current));
	const dark = $derived(MAP_STYLES[scene.style].dark);
	let windowWidth = $state(window.innerWidth);
	let windowHeight = $state(window.innerHeight);
	let detent = $state<Detent>('medium');

	let preferred = $state(PANEL_WIDTH);
	let chartHeight = $state(0);
	let column = $state.raw<Snippet>();
	provideCompanion((value) => {
		column = value;
	});
	const layout = $derived(
		panelLayout({ width: windowWidth, height: windowHeight }, preferred, !!column)
	);
	provideMapLayout({
		get scene() {
			return scene;
		},
		get docked() {
			return layout.docked;
		},
		measureChart(height) {
			chartHeight = height;
		}
	});
	const insets = $derived(mapInsets(layout, detent, chartHeight));

	// An expanded sheet covers the map. Make room for Show on Map
	// before the surface frames the pin, once per request.
	const focus = $derived(scene.content.focus);
	$effect.pre(() => {
		if (focus && untrack(() => layout.kind === 'bottomSheet' && detent === 'large'))
			detent = 'medium';
	});
</script>

<svelte:window bind:innerWidth={windowWidth} bind:innerHeight={windowHeight} />

<div
	data-dark-scale={dark}
	class="shell"
	style:--panel-width="{layout.panel}px"
	style:--list-width="{PANEL_WIDTH}px"
	style:--panel-left="{layout.offset + PANEL_MARGIN}px"
	style:--map-left="{insets.left}px"
	style:--panel-margin="{PANEL_MARGIN}px"
>
	<MapView
		{dark}
		{scene}
		{locate}
		shortMap={layout.shortMap(insets.bottom)}
		covered={layout.kind === 'bottomSheet' && detent === 'large'}
		createSurface={createMapSurface}
		{insets}
	/>
	<Panel
		{layout}
		bind:detent
		bind:preferred
		column={layout.paired ? column : undefined}
		contentKey={screenKey}
	>
		{@render children()}
		<UnitPicker />
	</Panel>
</div>

<style>
	.shell {
		position: fixed;
		inset: 0;
		overflow: hidden;
	}
</style>
