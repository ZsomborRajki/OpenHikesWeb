<script lang="ts">
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import AuthorText from './AuthorText.svelte';
	import { tick } from 'svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import type { Blocks } from './blocks.svelte.ts';
	const language = useLanguage();
	const t = $derived(language.text);
	let { blocks }: { blocks: Blocks } = $props();
	let summary = $state<HTMLElement>();
	function remove(index: number) {
		const person = blocks.people[index];
		if (!person) return;
		blocks.change(person, false);
		// Unblocking the open hike replaces this entire screen and focuses its Back button.
		void tick().then(() => summary?.focus());
	}
</script>

<details>
	<summary bind:this={summary}>
		{fill(t.blockedAuthors, { count: blocks.people.length.toLocaleString(language.locale) })}
	</summary>
	{#if blocks.people.length}
		<p>{t.unblockHint}</p>
		{#each blocks.people as person, i (person.authorID)}
			<ActionButton onclick={() => remove(i)}>
				<AuthorText text={t.unblockAuthor} name={person.authorName} />
			</ActionButton>
		{/each}
	{:else}<p>
			{t.blockHint}
		</p>{/if}
</details>
{#if blocks.unreadable}
	<p role="alert">{t.blocksUnreadable}</p>
	<ActionButton onclick={() => blocks.reload()}>{t.reloadBlocks}</ActionButton>
{:else if blocks.failed}
	<p role="alert">
		{t.blocksFailed}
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
