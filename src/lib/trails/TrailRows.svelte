<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import TrailSummary from './TrailSummary.svelte';
	import type { TrailBrowser } from './trail-browser.svelte.ts';

	const language = useLanguage();
	const t = $derived(language.text);
	interface Props {
		browser: TrailBrowser;
		open: (id: number) => void;
		point?: (id: number | undefined) => void;
		current?: number;
	}
	let { browser, open, point, current }: Props = $props();
	$effect(() => {
		if (current !== undefined)
			document.getElementById('trail-' + String(current))?.scrollIntoView({ block: 'nearest' });
	});
	let hovered = $state<number>();
	let focused = $state<number>();
	$effect(() => {
		const id = hovered ?? focused;
		point?.(browser.trails.some((t) => t.relationId === id) ? id : undefined);
	});
</script>

{#if current !== undefined}
	<h2>{t.trails}</h2>
{/if}
<GroupedList>
	{#each browser.trails as trail (trail.relationId)}
		<li>
			<button
				type="button"
				class="row"
				aria-current={current === trail.relationId ? 'page' : undefined}
				id="trail-{trail.relationId}"
				onpointerenter={() => {
					hovered = trail.relationId;
				}}
				onpointerleave={() => {
					hovered = undefined;
				}}
				onfocus={() => {
					hovered = undefined;
					focused = trail.relationId;
				}}
				onblur={() => {
					focused = undefined;
				}}
				onclick={() => open(trail.relationId)}
			>
				<TrailSummary {trail} />
			</button>
		</li>
	{/each}
</GroupedList>

<style>
	h2 {
		font: var(--text-title3);
		margin-bottom: var(--space-4);
	}

	.row[aria-current] {
		box-shadow: inset var(--space-1) 0 var(--accent);
		background: var(--fill);
	}

	.row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		text-align: left;
		width: 100%;
		padding: var(--space-3);
	}

	.row:hover,
	.row:focus-visible {
		background: var(--fill);
		outline-offset: calc(-1 * var(--space-1));
	}
</style>
