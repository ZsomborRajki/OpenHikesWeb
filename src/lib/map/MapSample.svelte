<!-- These samples draw the same small valley in each palette. Opening
     Map Modes never asks a tile server for previews of the reader's area. -->
<script lang="ts">
	import { MAP_STYLES, type MapStyle } from './map-style.ts';
	import { GROUND, INK, LANDCOVER } from './style/carto-palette.ts';
	import { colorFor, paletteFor } from './style/palettes.ts';
	let { mode }: { mode: MapStyle } = $props();
	const palette = $derived(paletteFor(mode));
	const color = (hex: string) => colorFor(palette, hex, 'fill');
</script>

<svg viewBox="0 0 64 40" aria-hidden="true">
	<rect width="64" height="40" fill={color(GROUND.land)} />
	<path d="M0 0H63L47 10 39 7 28 13 19 23 10 21 0 27Z" fill={color(LANDCOVER.forest)} />
	<path d="M0 38Q9 23 23 30T60 17L64 40H0Z" fill={color(LANDCOVER.grassland)} />
	{#if MAP_STYLES[mode].relief}
		<path d="M3 0L10 15 17 10 23 2 41 0Z" fill={color(GROUND.land)} opacity=".45" />
		<path d="M10 15L17 10 23 2 41 0 29 5 24 13Z" fill="currentColor" opacity=".22" />
		<g fill="none" stroke={colorFor(palette, INK.contour, 'line')} opacity=".8" stroke-width=".8">
			<path
				d="M-1 6Q12 17 19 3T40 -3M-1 11Q12 22 21 9T43 0M-1 17Q12 27 25 12T49 2M0 21Q12 32 28 16T55 4"
			/>
		</g>
	{/if}
	<path
		d="M-2 34C12 23 24 29 36 18S56 16 66 8V13C53 17 48 16 39 23S13 27 -2 39Z"
		fill={color(GROUND.water)}
	/>
	{#if mode === 'carto'}
		<path d="M27 27L64 19V40H34Z" fill={color(LANDCOVER.urban_area)} />
		<g fill="none" stroke={colorFor(palette, INK.street, 'surface')} stroke-width="2">
			<path d="M24 24L62 44M33 18L67 35M24 41L44 14M39 42L59 16M52 44L69 25" />
		</g>
	{:else}
		<path
			d="M-1 10L10 19 17 16 25 22 31 16 42 13 54 -1"
			stroke={colorFor(palette, INK.footway, 'line')}
			stroke-width="1.5"
			stroke-dasharray="3 2"
			fill="none"
		/>
		<path
			d="M47 25l5 -1 1 4-5 1zM39 30l4 -1 1 5-4 1zM51 32l5 -2 2 5-5 2z"
			fill={color(GROUND.building)}
		/>
	{/if}
	<path
		d="M12 41Q17 33 32 34T53 23L67 16"
		stroke={colorFor(palette, INK.primaryCasing, 'casing')}
		stroke-width="4"
		fill="none"
	/>
	<path
		d="M12 41Q17 33 32 34T53 23L67 16"
		stroke={colorFor(palette, INK.primary, 'surface')}
		stroke-width="3"
		fill="none"
	/>
</svg>

<style>
	svg {
		flex: none;
		width: var(--map-sample-width);
		border-radius: var(--space-2);
		box-shadow: var(--control-thumb-shadow);
	}
</style>
