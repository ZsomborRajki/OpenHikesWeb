<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import AuthorText from './published/AuthorText.svelte';
	import { formatDay } from '#lib/general/formatting.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import { publicKey } from './published/publication.ts';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import TrailSummary from './TrailSummary.svelte';
	import type { TrailBrowser } from './trail-browser.svelte.ts';
	const units = useUnits();
	const language = useLanguage();
	const t = $derived(language.text);
	interface Props {
		browser: TrailBrowser;
		publish: (id: string) => void;
		open: (id: number) => void;
		point?: (id: number | undefined) => void;
		current?: number;
	}
	let { publish, browser, open, point, current }: Props = $props();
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
	{#each browser.nearby?.rows ?? [] as row (row.id)}
		<li>
			<button type="button" class="row" id={publicKey(row.id)} onclick={() => publish(row.id)}>
				<span class="published">
					<strong><bdi>{row.title}</bdi></strong>
					<span>
						<AuthorText text={t.publishedBy} name={row.authorName} />{#if row.hikeDate}
							· {formatDay(row.hikeDate, language.locale)}{/if} · {units.format.roadDistance(
							row.distanceMeters
						)}
					</span>
				</span>
			</button>
		</li>
	{/each}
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
	.published {
		display: grid;
		gap: var(--space-1);
		overflow-wrap: anywhere;
		font: var(--text-subheadline);
	}

	.published strong {
		font: var(--text-headline);
	}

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
