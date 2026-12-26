<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	const language = useLanguage();
	let { text, name }: { text: string; name: string } = $props();
</script>

{#each text.split('{name}') as part, i (i)}{#if i}<bdi>
			{name || language.text.anonymousAuthor}
		</bdi>{/if}{part}{/each}
