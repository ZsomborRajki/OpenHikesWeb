<script lang="ts">
	import { tick } from 'svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import type { LibraryActions } from './library-actions.svelte.ts';
	import LibraryProblem from './LibraryProblem.svelte';
	let { actions }: { actions: LibraryActions } = $props();
	let undo = $state<HTMLDivElement>();
	let notice = $state<HTMLParagraphElement>();
	const message = $derived(
		actions.notice === 'restored'
			? 'Hikes restored.'
			: actions.notice === 'download'
				? 'Download requested.'
				: actions.notice === 'deleted'
					? 'Deletion complete.'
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
			{actions.removed} deleted. {actions.recovery
				? 'Keep this page open until you recover your hikes.'
				: 'Undo is available for 10 seconds after deletion.'}
		</p>
		<ActionRow>
			<ActionButton unavailable={actions.busy} onclick={() => void restore()}>
				Undo Delete
			</ActionButton>
			{#if actions.recovery}
				<ActionButton unavailable={actions.busy} onclick={() => void restore(true)}>
					Restore as Copies
				</ActionButton>
				<ActionButton unavailable={actions.busy} onclick={() => actions.downloadRemoved()}>
					Download Deleted GPX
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
