<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import Dialog from '#lib/design/Dialog.svelte';
	import Switch from '#lib/design/Switch.svelte';
	import type { MapScene } from '#lib/map/map-scene.svelte.ts';
	import { MAP_STYLES, type MapStyle } from '#lib/map/map-style.ts';
	import type { RouteLayer } from '#lib/map/map-surface.ts';
	import MapSample from '#lib/map/MapSample.svelte';

	let { scene, layer }: { scene: MapScene; layer: RouteLayer } = $props();
	const id = $props.id();
	const units = useUnits();
	const choices = Object.keys(MAP_STYLES) as MapStyle[];
	let shown = $state(true);
	let routes = $state(true);
	onMount(() => {
		routes = layer.enabled;
	});
	$effect(() => {
		if (!shown) void tick().then(() => scene.showRoutes());
	});
</script>

<Dialog
	bind:open={shown}
	title="Map Modes"
	message="Zoom in on a terrain map to see shaded slopes and contour heights in {units.format
		.road === 'metric'
		? 'meters'
		: 'feet'}."
>
	<div class="choices" role="radiogroup" aria-label="Map style">
		{#each choices as mode (mode)}
			<label>
				<MapSample {mode} />
				<span>
					{MAP_STYLES[mode].name}
					{#if mode === 'carto'}
						<small id="{id}-source">Loads tiles from OpenStreetMap</small>
					{/if}
				</span>
				<input
					type="radio"
					name={id}
					value={mode}
					aria-label={MAP_STYLES[mode].name}
					aria-describedby={mode === 'carto' ? id + '-source' : undefined}
					checked={scene.style === mode}
					onchange={() => scene.chooseStyle(mode)}
				/>
			</label>
		{/each}
	</div>
	<div class="switches">
		{#if scene.style !== 'carto'}
			<Switch
				label="Match device appearance"
				on={scene.followsDevice}
				onChange={(on) => scene.followDevice(on)}
			/>
		{/if}
		<Switch
			label="Hiking Routes"
			on={routes}
			onChange={(on) => {
				routes = on;
				layer.setEnabled(on);
			}}
		/>
	</div>
	<p>
		Routes use the style of <a
			href="https://hiking.waymarkedtrails.org/"
			target="_blank"
			rel="noopener noreferrer"
		>
			Waymarked Trails
		</a>. Outside drawing and editing, select a line to see its name. Hold Shift and press an arrow
		key to pan a little, then Enter to select under the ring.
	</p>
	<ActionButton variant="prominent" onclick={() => (shown = false)}>Done</ActionButton>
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
