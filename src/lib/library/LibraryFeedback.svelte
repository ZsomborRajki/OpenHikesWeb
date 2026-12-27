<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { tick } from 'svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import type { LibraryActions } from './library-actions.svelte.ts';
	import LibraryProblem from './LibraryProblem.svelte';

	const language = useLanguage();
	const t = $derived(language.text);

	let { actions }: { actions: LibraryActions } = $props();
	let undo = $state<HTMLDivElement>();
	let notice = $state<HTMLParagraphElement>();
	const message = $derived(
		actions.notice === 'restored'
			? t.restored
			: actions.notice === 'download'
				? t.downloadRequested
				: actions.notice === 'deleted'
					? t.deleted
					: ''
	);
	async function restore(copies = false) {
		await actions.undo(copies);
		await tick();
		if (!actions.removed) notice?.focus();
	}
	$effect(() => {
		if (actions.removed && !actions.recovery) undo?.querySelector('button')?.focus();
	});
	$effect.pre(() => {
		if (actions.notice === 'deleted' && undo?.matches(':focus-within'))
			void tick().then(() => notice?.focus());
	});
</script>

<LibraryProblem problem={actions.problem} />
<p role="status" tabindex="-1" bind:this={notice}>{message}</p>
{#if actions.removed}
	<div bind:this={undo}>
		<p role="status">
			{language.count(t.deletedCount, actions.removed)}
			{actions.recovery ? t.keepOpen : t.undoTime}
		</p>
		<ActionRow>
			<ActionButton unavailable={actions.busy} onclick={() => void restore()}>
				{t.undoDelete}
			</ActionButton>
			{#if actions.recovery}
				<ActionButton unavailable={actions.busy} onclick={() => void restore(true)}>
					{t.restoreCopies}
				</ActionButton>
				<ActionButton unavailable={actions.busy} onclick={() => actions.downloadRemoved(t.myHikes)}>
					{t.downloadDeleted}
				</ActionButton>
			{/if}
		</ActionRow>
	</div>
{/if}

<style>
	div {
		display: grid;
		gap: var(--space-2);
	}

	p {
		font: var(--text-subheadline);
	}

	p:empty {
		position: absolute;
	}
</style>
