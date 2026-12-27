<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import type { CuratedTrail } from './trail-cell-library.ts';

	const language = useLanguage();
	const t = $derived(language.text);
	let { mark }: { mark: NonNullable<CuratedTrail['facts']['waymark']> } = $props();
</script>

{#if mark.color}<span class="paint" style:background="var(--waymark-{mark.color})"></span>
{/if}{[mark.color ? t[mark.color].toLocaleLowerCase(language.language) : null, mark.reference]
	.filter(Boolean)
	.join(' ')}

<style>
	.paint {
		display: inline-block;
		width: var(--space-3);
		height: var(--space-3);
		margin-right: var(--space-1);
		border: var(--map-rule) solid var(--secondary-label);
		border-radius: 50%;
	}
</style>
