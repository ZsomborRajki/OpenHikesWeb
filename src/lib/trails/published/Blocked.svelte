<script lang="ts">
	import { tick } from 'svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import type { Blocks } from './blocks.svelte.ts';
	let { blocks }: { blocks: Blocks } = $props();
	let summary: HTMLElement;
	function remove(index: number) {
		const person = blocks.people[index];
		if (!person) return;
		blocks.change(person, false);
		void tick().then(() => summary.focus());
	}
</script>

<details>
	<summary bind:this={summary}>Blocked Authors ({blocks.people.length})</summary>
	{#if blocks.people.length}
		<p>Unblock an author to see their hikes and photos again in this browser.</p>
		{#each blocks.people as person, i (person.authorID)}
			<ActionButton onclick={() => remove(i)}>Unblock <bdi>{person.authorName}</bdi></ActionButton>
		{/each}
	{:else}<p>
			Block an author on a published hike to hide their hikes and photos in this browser.
		</p>{/if}
</details>
{#if blocks.unreadable}
	<p role="alert">We couldn’t read your blocked authors. Published hikes are hidden.</p>
	<ActionButton onclick={() => blocks.reload()}>Reload Blocked Authors</ActionButton>
{:else if blocks.failed}
	<p role="alert">
		We couldn’t save this change. Check browser storage. Changes may be lost on reload.
	</p>
{/if}

<style>
	details {
		overflow-wrap: anywhere;
	}

	summary {
		font: var(--text-subheadline-strong);
		color: var(--accent);
		min-height: var(--tap-target);
		cursor: pointer;
	}

	p {
		font: var(--text-footnote);
		margin-bottom: var(--space-2);
	}
</style>
