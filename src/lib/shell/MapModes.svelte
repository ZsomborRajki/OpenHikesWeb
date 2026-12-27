<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import Dialog from '#lib/design/Dialog.svelte';
	import Switch from '#lib/design/Switch.svelte';
	import type { MapScene } from '#lib/map/map-scene.svelte.ts';
	import { MAP_STYLES, type MapStyle } from '#lib/map/map-style.ts';
	import type { RouteLayer } from '#lib/map/map-surface.ts';
	import MapSample from '#lib/map/MapSample.svelte';

	let { scene, layer }: { scene: MapScene; layer: RouteLayer | undefined } = $props();
	const id = $props.id();
	const language = useLanguage();
	const t = $derived(language.text);
	const units = useUnits();
	// Without WebGL the sketch can change its colors but has no tile sources.
	const choices = $derived(
		layer ? (Object.keys(MAP_STYLES) as MapStyle[]) : (['openhikes', 'dark'] as const)
	);
	const label = (mode: MapStyle) =>
		layer ? MAP_STYLES[mode].name : MAP_STYLES[mode].dark ? t.dark : t.light;
	let shown = $state(true);
	let routes = $state(true);
	onMount(() => {
		routes = layer?.enabled ?? false;
	});
	$effect(() => {
		if (!shown) void tick().then(() => scene.showRoutes());
	});
</script>

<Dialog
	bind:open={shown}
	title={t.mapModes}
	message={layer
		? 'Zoom in on a terrain map to see shaded slopes and contour heights in ' +
			(units.format.road === 'metric' ? 'meters' : 'feet') +
			'.'
		: 'Choose the colors of the route and pins on this sketch map.'}
>
	<div class="choices" role="radiogroup" aria-label="Map style">
		{#each choices as mode (mode)}
			<label>
				{#if layer}<MapSample {mode} />{/if}
				<span>
					{label(mode)}
					{#if mode === 'carto'}
						<small id="{id}-source">Loads tiles from OpenStreetMap</small>
					{/if}
				</span>
				<input
					type="radio"
					name={id}
					value={mode}
					aria-label={label(mode)}
					aria-describedby={mode === 'carto' ? id + '-source' : undefined}
					checked={scene.style === mode}
					onchange={() => scene.chooseStyle(mode)}
				/>
			</label>
		{/each}
	</div>
	<div class="switches">
		{#if layer && MAP_STYLES[scene.style].relief}
			<Switch label="3D Terrain" on={scene.raised} onChange={(on) => scene.raise(on)} />
		{/if}
		{#if scene.style !== 'carto'}
			<Switch
				label="Match device appearance"
				on={scene.followsDevice}
				onChange={(on) => scene.followDevice(on)}
			/>
		{/if}
		{#if layer}
			<Switch
				label={t.hikingRoutes}
				on={routes}
				onChange={(on) => {
					routes = on;
					layer.setEnabled(on);
				}}
			/>
		{/if}
	</div>
	{#if layer}
		<p>
			Routes use the style of <a
				href="https://hiking.waymarkedtrails.org/"
				target="_blank"
				rel="noopener noreferrer"
			>
				Waymarked Trails
			</a>. Outside drawing and editing, select a line to see its name. {#if scene.raised}Right-drag,
				use two fingers or hold Shift and use the arrow keys to tilt and rotate.{/if} Hold {scene.raised
				? 'Alt or Option'
				: 'Shift'} and press an arrow key to pan a little, then Enter to select under the ring.
		</p>
	{/if}
	<ActionButton variant="prominent" onclick={() => (shown = false)}>{t.done}</ActionButton>
</Dialog>

<style>
	.choices,
	.switches {
		background: var(--group);
		border-radius: var(--radius-group);
		text-align: left;
	}

	.choices {
		display: grid;
	}

	label {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		min-height: var(--tap-target);
		padding: var(--space-2) var(--space-3);
		font: var(--text-subheadline);
		cursor: pointer;
		border-radius: var(--radius-control);
	}

	label:hover {
		background: var(--fill);
	}

	label:has(:checked) {
		font: var(--text-subheadline-strong);
		background: var(--fill);
	}

	label:has(:focus-visible) {
		outline: var(--map-dot-edge) solid var(--accent);
	}

	span {
		overflow-wrap: anywhere;
	}

	input {
		flex: none;
		margin: 0 0 0 auto;
		width: var(--space-5);
		height: var(--space-5);
		accent-color: var(--accent);
		cursor: pointer;
	}

	small,
	p {
		display: block;
		font: var(--text-footnote);
		color: var(--secondary-label);
	}

	a {
		text-decoration: underline;
	}
</style>
