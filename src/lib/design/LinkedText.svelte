<!-- Only the caller supplies the markup. Translators can move each named link. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	let { text, source, license }: { text: string; source: Snippet; license?: Snippet } = $props();
</script>

{#each text.split(/(\{source\}|\{license\})/) as part, index (index)}
	{#if part === '{source}'}{@render source()}{:else if part === '{license}'}{@render license?.()}{:else}{part}{/if}
{/each}
